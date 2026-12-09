// ============================================================
// Edge Function: autosystem-cartoes-abertos
//
// Consultoria › Análise de cartões › Painel (Autosystem). Cartões EM ABERTO, ao
// vivo, já somados no servidor (são milhares de vendas no cartão por dia):
//   - venda no cartão = movto que DEBITA a conta do cartão (1.3.01.x), ainda sem
//     baixa (child = 0 — mesmo critério de autosystem-contas-receber);
//   - vencimento = movto.vencto; autorização = movto.documento.
//
// Resposta:
//   totais:  { atraso, hoje, a_vencer } (+ qtd de cada)
//   vencer:  [{ conta, conta_nome, vencto, valor, qtd }]   (hoje em diante, por conta × dia)
//   atraso:  [{ conta, conta_nome, valor, qtd }]           (vencidos, por conta)
//   detalhe: [{ conta, empresa, vencto, data, valor, documento }]  (vencidos, até 3.000, mais antigos primeiro)
//
// Body: { rede_id, empresa_codigos[], contas_cartao[], hoje, dias_vencidos?, dias_futuros? }
//   contas_cartao = contas classificadas como Cartão/PIX (as_rede_conta_categoria).
// Só SELECT no banco do cliente.
// ============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { obterRede, executarQuery, decodeRowText, autorizarAcesso } from '../_shared/autosystem-query.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MAX_DETALHE = 3000;

function json(body: unknown, status = 200) {
  const replacer = (_k: string, v: unknown) => {
    if (typeof v === 'bigint') {
      return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(v) : v.toString();
    }
    return v;
  };
  return new Response(JSON.stringify(body, replacer), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const addDias = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dataIso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? '')).slice(0, 10);

// $1 empresas, $2 contas, $3 de, $4 até (vencimento)
const CTE = `
  with a as (
    select m.empresa, m.conta_debitar::text as conta, m.vencto, m.data, m.valor, m.documento
    from movto m
    where m.empresa = any($1::bigint[])
      and m.conta_debitar::text = any($2::text[])
      and m.child = 0
      and m.vencto between $3 and $4
  )`;

// $5 hoje
const SQL_VENCER = `${CTE}
  select a.conta, convert_to(coalesce(c.nome::text, ''), 'LATIN1') as conta_nome,
         a.vencto, sum(a.valor) as valor, count(*) as qtd
  from a left join conta c on c.codigo = a.conta
  where a.vencto >= $5
  group by a.conta, c.nome, a.vencto`;

const SQL_ATRASO = `${CTE}
  select a.conta, convert_to(coalesce(c.nome::text, ''), 'LATIN1') as conta_nome,
         sum(a.valor) as valor, count(*) as qtd
  from a left join conta c on c.codigo = a.conta
  where a.vencto < $5
  group by a.conta, c.nome`;

const SQL_DETALHE = `${CTE}
  select a.conta, a.empresa, a.vencto, a.data, a.valor,
         convert_to(coalesce(a.documento::text, ''), 'LATIN1') as documento
  from a
  where a.vencto < $5
  order by a.vencto, a.data
  limit ${MAX_DETALHE}`;

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Body JSON inválido' }, 400); }
  const redeId = body.rede_id;
  const empresaCodigos = Array.isArray(body.empresa_codigos) ? body.empresa_codigos : [];
  const contas = Array.isArray(body.contas_cartao) ? body.contas_cartao.map(String).filter(Boolean) : [];
  const hoje = String(body.hoje || '');
  const diasVencidos = Math.min(Math.max(Number(body.dias_vencidos) || 90, 1), 730);
  const diasFuturos = Math.min(Math.max(Number(body.dias_futuros) || 400, 1), 800);
  if (!redeId) return json({ error: 'rede_id é obrigatório' }, 400);
  if (!empresaCodigos.length) return json({ error: 'empresa_codigos[] é obrigatório' }, 400);
  if (!ISO.test(hoje)) return json({ error: 'hoje é obrigatório (YYYY-MM-DD)' }, 400);
  const vazio = { totais: { atraso: 0, hoje: 0, a_vencer: 0, qtd_atraso: 0, qtd_hoje: 0, qtd_a_vencer: 0 }, vencer: [], atraso: [], detalhe: [], detalhe_truncado: false };
  if (!contas.length) return json(vazio);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return json({ error: 'SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados' }, 500);
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  try {
    await autorizarAcesso(supabase, req, redeId, { empresasCodigos: empresaCodigos, exigirEmpresas: true });
    const rede = await obterRede(supabase, redeId);
    const empresas = empresaCodigos.map((v: unknown) => Number(v)).filter((n: number) => Number.isFinite(n));
    const params = [empresas, contas, addDias(hoje, -diasVencidos), addDias(hoje, diasFuturos), hoje];
    const opt = { encoding: 'SQL_ASCII' as const };
    const [vencer, atraso, detalhe] = await Promise.all([
      executarQuery(rede, SQL_VENCER, params, opt),
      executarQuery(rede, SQL_ATRASO, params, opt),
      executarQuery(rede, SQL_DETALHE, params, opt),
    ]);
    const nome = new Set(['conta_nome']);
    const doc = new Set(['documento']);
    const linhasVencer = vencer.map((r: any) => {
      const x = decodeRowText(r, nome, 'windows-1252');
      return { conta: String(x.conta), conta_nome: String(x.conta_nome || '').trim(), vencto: dataIso(x.vencto), valor: Number(x.valor) || 0, qtd: Number(x.qtd) || 0 };
    });
    const linhasAtraso = atraso.map((r: any) => {
      const x = decodeRowText(r, nome, 'windows-1252');
      return { conta: String(x.conta), conta_nome: String(x.conta_nome || '').trim(), valor: Number(x.valor) || 0, qtd: Number(x.qtd) || 0 };
    });
    const linhasDetalhe = detalhe.map((r: any) => {
      const x = decodeRowText(r, doc, 'windows-1252');
      return { conta: String(x.conta), empresa: Number(x.empresa), vencto: dataIso(x.vencto), data: dataIso(x.data), valor: Number(x.valor) || 0, documento: String(x.documento || '').trim() };
    });
    const soma = (l: any[], f: (x: any) => boolean) => l.filter(f).reduce((s, x) => s + x.valor, 0);
    const qtd = (l: any[], f: (x: any) => boolean) => l.filter(f).reduce((s, x) => s + x.qtd, 0);
    return json({
      totais: {
        atraso: soma(linhasAtraso, () => true), qtd_atraso: qtd(linhasAtraso, () => true),
        hoje: soma(linhasVencer, x => x.vencto === hoje), qtd_hoje: qtd(linhasVencer, x => x.vencto === hoje),
        a_vencer: soma(linhasVencer, x => x.vencto > hoje), qtd_a_vencer: qtd(linhasVencer, x => x.vencto > hoje),
      },
      vencer: linhasVencer,
      atraso: linhasAtraso,
      detalhe: linhasDetalhe,
      detalhe_truncado: linhasDetalhe.length >= MAX_DETALHE,
      dias_vencidos: diasVencidos,
    });
  } catch (err) {
    return json({ error: 'Falha ao consultar o servidor Autosystem', detail: err instanceof Error ? err.message : String(err) }, 502);
  }
});
