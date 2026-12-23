// ============================================================
// Edge Function: bpo-titulos-cci
//
// Cobrança do BPO (migration 275, DECISIONS D40): lê na auditoria do Webposto
// (Quality V1/AUDITORIA, origem RETAGUARDA) os títulos a pagar INCLUÍDOS no
// período de UMA empresa SEM nota de entrada vinculada, e grava em
// bpo_cobranca_titulo (chave = Referência do título ou, sem ela, o item da
// auditoria — titulosDaAuditoria). Títulos excluídos no ERP
// ficam marcados. Não mexe na escolha `cobrar` da CCI.
//
// Body: { cliente_id, data_de, data_ate, dia_max? }
//   dia_max: continua uma leitura que não terminou (do dia para trás); a resposta
//   devolve `proximo_dia` enquanto houver dia por ler.
// Quem chama: admin da CCI nível 3 ou com a permissão 'contratos', que enxergue a
// empresa (mesma regra de cci_cobranca_pode). Só Webposto.
// ============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { claimsVerificados } from '../_shared/auth-jwt.ts';
import { hojeBR } from '../_shared/dataBR.ts';
import { titulosDaAuditoria } from '../_shared/auditoriaNotaEntrada.js';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

class ErroHttp extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIMITE_AUDITORIA = 1000;       // máximo da API; sem cursor → janela cheia é dividida
const MAX_PERIODO = 62;
const ORCAMENTO_MS = 110_000;
const DIA = 864e5;
const somaDias = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DIA).toISOString().slice(0, 10);
const fmtBR = (ms: number) => new Date(ms - 3 * 3600_000).toISOString().slice(0, 19) + '-03:00';

async function emParalelo<T, R>(itens: T[], limite: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const saida: R[] = new Array(itens.length);
  let i = 0;
  const trabalhador = async () => { while (i < itens.length) { const k = i++; saida[k] = await fn(itens[k]); } };
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, trabalhador));
  return saida;
}

// Mesma regra de cci_cobranca_pode (273)
async function autorizar(supabase: any, req: Request, cliente: any) {
  const c = await claimsVerificados(req);
  if (c?.cci_tipo !== 'admin') throw new ErroHttp(403, 'Só a CCI lê os títulos para a cobrança.');
  const nivel = Number(c.cci_nivel_admin) || 1;
  const perms: string[] = Array.isArray(c.cci_permissoes) ? c.cci_permissoes : [];
  if (nivel !== 3 && !perms.includes('contratos')) throw new ErroHttp(403, 'Sem permissão para a cobrança do BPO.');
  if (nivel !== 1) return;
  const { data: u, error } = await supabase.from('cci_usuarios_sistema').select('acesso_redes').eq('id', c.cci_usuario_id).maybeSingle();
  if (error || !u) throw new ErroHttp(403, 'Usuário não encontrado.');
  const a = u.acesso_redes;
  if (a == null) return;
  const tem = (lista: unknown, id: unknown) => Array.isArray(lista) && !!id && lista.map(String).includes(String(id));
  if (!tem(a.empresas, cliente.id) && !tem(a.chaves_api, cliente.chave_api_id) && !tem(a.as_redes, cliente.as_rede_id)) {
    throw new ErroHttp(403, 'Empresa fora das redes liberadas para este usuário.');
  }
}

async function auditoria(urlBase: string, apiKey: string, empresaCodigo: number, deMs: number, ateMs: number, nivel = 0): Promise<any[]> {
  const qp = new URLSearchParams({
    dataInicial: fmtBR(deMs), dataFinal: fmtBR(ateMs), filiais: String(empresaCodigo), origens: 'RETAGUARDA', limite: String(LIMITE_AUDITORIA),
  });
  let data: any = null;
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    const res = await fetch(`${urlBase}/V1/AUDITORIA?${qp}`, { headers: { 'x-api-key': apiKey }, signal: AbortSignal.timeout(60_000) });
    if (res.status === 401 || res.status === 403) {
      throw new ErroHttp(412, 'A auditoria do Webposto não está liberada para a chave desta rede. Peça à Quality para vincular um usuário à chave da API.');
    }
    if (res.ok) { data = await res.json(); break; }
    if (res.status < 500 || tentativa === 3) throw new Error(`Quality AUDITORIA respondeu HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 700 * tentativa));
  }
  const eventos = (Array.isArray(data) ? data : data?.resultados || []) as any[];
  if (eventos.length >= LIMITE_AUDITORIA && nivel < 6 && ateMs - deMs > 1000) {
    const meio = deMs + Math.floor((ateMs - deMs) / 2000) * 1000;
    const [a, b] = await Promise.all([
      auditoria(urlBase, apiKey, empresaCodigo, deMs, meio, nivel + 1),
      auditoria(urlBase, apiKey, empresaCodigo, meio + 1000, ateMs, nivel + 1),
    ]);
    return [...a, ...b];
  }
  return eventos;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Body JSON inválido' }, 400); }
  const clienteId = String(body?.cliente_id || '');
  const de = String(body?.data_de || ''), ate = String(body?.data_ate || '');
  const diaMax: string | null = ISO.test(body?.dia_max || '') ? body.dia_max : null;
  if (!UUID.test(clienteId) || !ISO.test(de) || !ISO.test(ate) || de > ate) return json({ error: 'Informe cliente_id, data_de e data_ate.' }, 400);
  if ((Date.parse(ate) - Date.parse(de)) / DIA > MAX_PERIODO) return json({ error: `Período de no máximo ${MAX_PERIODO} dias.` }, 400);

  const supaUrl = Deno.env.get('SUPABASE_URL');
  const supaKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supaUrl || !supaKey) return json({ error: 'SUPABASE_URL/SERVICE_ROLE_KEY não configurados' }, 500);
  const supabase = createClient(supaUrl, supaKey, { auth: { persistSession: false } });

  const inicio = Date.now();
  try {
    const { data: cliente, error } = await supabase.from('clientes')
      .select('id, chave_api_id, as_rede_id, empresa_codigo').eq('id', clienteId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!cliente) throw new ErroHttp(404, 'Empresa não encontrada.');
    await autorizar(supabase, req, cliente);
    if (!cliente.chave_api_id) throw new ErroHttp(412, 'A leitura dos títulos está disponível só para redes Webposto.');
    if (cliente.empresa_codigo == null) throw new ErroHttp(412, 'Empresa sem código Webposto.');

    const { data: chave, error: e2 } = await supabase.from('chaves_api').select('chave, url_base').eq('id', cliente.chave_api_id).maybeSingle();
    if (e2 || !chave?.chave) throw new ErroHttp(412, 'Rede Webposto sem chave da API Quality.');
    const urlBase = String(chave.url_base || 'https://web.qualityautomacao.com.br/INTEGRACAO').replace(/\/+$/, '');

    // dias do período até hoje, do mais recente para trás (numa continuação, a partir de dia_max)
    const hoje = hojeBR();
    let fim = ate > hoje ? hoje : ate;
    if (diaMax && diaMax < fim) fim = diaMax;
    const dias: string[] = [];
    for (let d = fim; d >= de; d = somaDias(d, -1)) dias.push(d);

    let lidos = 0, gravados = 0, excluidos = 0;
    const exclusoes: any[] = [];   // aplicadas no fim: a leitura vai do dia mais recente para trás
    for (let i = 0; i < dias.length; i += 10) {
      if (Date.now() - inicio > ORCAMENTO_MS) break;
      const bloco = dias.slice(i, i + 10);
      const listas = await emParalelo(bloco, 5, (d) => {
        const ms = Date.parse(`${d}T00:00:00-03:00`);
        return auditoria(urlBase, chave.chave, cliente.empresa_codigo, ms, ms + DIA - 1000);
      });
      lidos += bloco.length;
      const r = titulosDaAuditoria(listas.flat());
      const linhas = [...r.incluidos.values()].filter((t: any) => !t.com_nota).map((t: any) => ({
        cliente_id: clienteId, referencia: t.referencia, numero: t.numero, parcela: t.parcela, parcelas: t.parcelas,
        fornecedor: t.fornecedor, plano_conta: t.plano_conta, descricao: t.descricao, valor: t.valor,
        data_movimento: t.data_movimento, vencimento: t.vencimento, lancado_por: t.lancado_por, lancado_em: t.lancado_em,
        sincronizado_em: new Date().toISOString(),
      }));
      // upsert sem `cobrar`: a escolha da CCI fica como está
      for (let k = 0; k < linhas.length; k += 500) {
        const { error: e3 } = await supabase.from('bpo_cobranca_titulo').upsert(linhas.slice(k, k + 500), { onConflict: 'cliente_id,referencia' });
        if (e3) throw new Error('Gravar títulos: ' + e3.message);
      }
      gravados += linhas.length;
      exclusoes.push(...r.exclusoes);
    }
    for (const x of exclusoes) {
      // pela Referência; sem ela, pelo título (número + parcela + fornecedor + valor) incluído antes da exclusão
      let q = supabase.from('bpo_cobranca_titulo').update({ excluido_erp_em: x.quando })
        .eq('cliente_id', clienteId).lt('lancado_em', x.quando).is('excluido_erp_em', null);
      if (x.referencia) q = q.eq('referencia', x.referencia);
      else if (x.numero && x.valor != null) {
        q = q.eq('numero', x.numero).eq('valor', x.valor);
        q = x.parcela ? q.eq('parcela', x.parcela) : q.is('parcela', null);
        q = x.fornecedor ? q.eq('fornecedor', x.fornecedor) : q.is('fornecedor', null);
      } else continue;
      const { data: ex, error: e4 } = await q.select('id');
      if (e4) throw new Error('Marcar título excluído: ' + e4.message);
      excluidos += ex?.length || 0;
    }

    return json({ ok: true, dias_lidos: lidos, titulos: gravados, excluidos, proximo_dia: lidos < dias.length ? dias[lidos] : null, ms: Date.now() - inicio });
  } catch (e) {
    const msg = (e as Error).message || String(e);
    console.error('[bpo-titulos-cci]', msg);
    return json({ error: msg }, e instanceof ErroHttp ? e.status : 502);
  }
});
