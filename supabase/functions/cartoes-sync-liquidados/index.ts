// ============================================================
// Edge Function: cartoes-sync-liquidados
//
// Consultoria › Análise de cartões › Painel. Importa os cartões LIQUIDADOS por dia
// para cci_cartao_liquidado_dia (migration 259), de uma rede, num intervalo:
//
//   Webposto   → CARTAO_REMESSA da Quality, pela data de pagamento, por
//                administradora (bruto = valorRemessa, taxa = taxasDespesas,
//                líquido = valorLiquido, ajuste = acréscimos). A data que o endpoint
//                filtra não é a de pagamento: busca com folga (60 dias antes) e
//                filtra pela data de pagamento.
//   Autosystem → baixas das contas de cartão no movto (mesma regra de
//                autosystem-cartoes-baixas: crédito na conta do cartão; débito em
//                banco/caixa = líquido, em conta de "taxa" = taxa, outra = ajuste).
//                Só SELECT no banco do cliente.
//
// Substitui o intervalo (apaga e regrava) — remessa/baixa estornada some. Marca
// em cci_cartao_liquidado_mes os meses cobertos por inteiro (até ontem).
//
// Body: { chave_api_id | as_rede_id, data_de, data_ate, empresa_codigos?, origem? }
//   empresa_codigos ausente → todas as empresas da rede. Intervalo máx. 4 meses
//   por chamada (o painel chama em blocos e mostra o progresso).
// Quem chama: admin (painel) ou servidor (pg_cron noturno, últimos 45 dias).
// ============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ehServidorOuAdmin } from '../_shared/autorizar-servidor.ts';
import { obterRede, executarQuery, decodeRowText } from '../_shared/autosystem-query.ts';
import { hojeBR } from '../_shared/dataBR.ts';
import { fetchQuality, origemQuality, COLUNAS_QUALITY, type RedeQuality } from '../_shared/quality.ts';

origemQuality('cartoes-sync-liquidados');

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const LIMITE_QUALITY = 1500;
const FOLGA_REMESSA_DIAS = 60;
const MAX_DIAS = 125;
const CHUNK = 500;

function json(body: unknown, status = 200) {
  const replacer = (_k: string, v: unknown) => (typeof v === 'bigint' ? Number(v) : v);
  return new Response(JSON.stringify(body, replacer), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const addDias = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dias = (de: string, ate: string) => Math.round((Date.parse(ate + 'T00:00:00Z') - Date.parse(de + 'T00:00:00Z')) / 86_400_000) + 1;
const num = (v: any) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const r2 = (v: number) => Math.round(v * 100) / 100;

// Meses inteiramente cobertos por [de, ate] (o mês corrente conta até ontem).
function mesesCobertos(de: string, ate: string, ontem: string): string[] {
  const out: string[] = [];
  let m = de.slice(0, 8) + '01';
  while (m <= ate) {
    const prox = (() => { const d = new Date(m + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); })();
    const fimMes = addDias(prox, -1);
    const precisaAte = fimMes < ontem ? fimMes : ontem;
    if (de <= m && ate >= precisaAte) out.push(m);
    m = prox;
  }
  return out;
}

// ─── Webposto ───────────────────────────────────────────────────────────────
async function buscarRemessas(rede: RedeQuality, empresa: number, de: string, ate: string): Promise<any[]> {
  // Blocos de 31 dias, cada um paginado por `ultimoCodigo`.
  const blocos: { de: string; ate: string }[] = [];
  for (let d = de; d <= ate; d = addDias(d, 31)) {
    const fim = addDias(d, 30);
    blocos.push({ de: d, ate: fim < ate ? fim : ate });
  }
  const partes = await Promise.all(blocos.map(async (b) => {
    const out: any[] = [];
    let ultimo = 0;
    while (true) {
      const qp = new URLSearchParams({ limite: String(LIMITE_QUALITY), dataInicial: b.de, dataFinal: b.ate, empresaCodigo: String(empresa) });
      if (ultimo > 0) qp.set('ultimoCodigo', String(ultimo));
      const res = await fetchQuality(rede, `CARTAO_REMESSA?${qp}`);
      if (!res.ok) throw new Error(`Quality CARTAO_REMESSA ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const data = await res.json();
      const lista = (data?.resultados || []) as any[];
      for (const x of lista) out.push(x);
      if (lista.length < LIMITE_QUALITY || !data?.ultimoCodigo) break;
      ultimo = data.ultimoCodigo;
    }
    return out;
  }));
  return partes.flat();
}

async function linhasWebposto(supabase: any, chaveApiId: string, empresas: number[], de: string, ate: string) {
  const { data: chave, error } = await supabase.from('chaves_api').select(COLUNAS_QUALITY).eq('id', chaveApiId).single();
  if (error || !chave) throw new Error('Chave da API não encontrada');
  const linhas: any[] = [];
  // 2 empresas por vez (cada uma abre ~6 blocos em paralelo; a Quality não gosta de rajada).
  for (let i = 0; i < empresas.length; i += 2) {
    const lote = empresas.slice(i, i + 2);
    const res = await Promise.all(lote.map(async (emp) => {
      const brutas = await buscarRemessas(chave, emp, addDias(de, -FOLGA_REMESSA_DIAS), addDias(ate, 5));
      const vistas = new Set<string>();
      const agg = new Map<string, any>();
      for (const r of brutas) {
        if (r.empresaCodigo != null && Number(r.empresaCodigo) !== emp) continue;
        const cod = String(r.cartaoRemessaCodigo ?? r.codigo ?? '');
        if (cod) { if (vistas.has(cod)) continue; vistas.add(cod); }
        const data = String(r.dataPagamento || r.dataRemessa || '').slice(0, 10);
        if (!ISO.test(data) || data < de || data > ate) continue;
        const cartao = String(r.administradoraCodigo ?? r.administradora ?? '?');
        const k = `${data}|${cartao}`;
        const g = agg.get(k) || {
          empresa_codigo: emp, data, cartao,
          cartao_nome: String(r.administradoraDescricao || r.adiministradoraDescricao || r.administradora || '').trim() || null,
          bruto: 0, taxa: 0, liquido: 0, ajuste: 0, qtd: 0,
        };
        g.bruto += num(r.valorRemessa); g.taxa += num(r.taxasDespesas);
        g.liquido += num(r.valorLiquido); g.ajuste += num(r.acrescimos); g.qtd += 1;
        agg.set(k, g);
      }
      return [...agg.values()];
    }));
    res.forEach(l => linhas.push(...l));
  }
  return linhas;
}

// ─── Autosystem ─────────────────────────────────────────────────────────────
// $1 empresas, $2/$3 período, $4 contas de cartão. Mesma classificação de
// autosystem-cartoes-baixas, agrupada também por empresa.
const SQL_AS = `
  with b as (
    select m.grid, m.data, m.empresa, m.conta_creditar::text as conta, m.valor,
           case when cd.nome ilike '%taxa%' or mm.nome ilike '%taxa%' then 'T'
                when m.conta_debitar::text like '1%' then 'L'
                else 'A' end as tipo
    from movto m
    left join conta cd on cd.codigo = m.conta_debitar
    left join motivo_movto mm on mm.grid = m.motivo
    where m.empresa = any($1::bigint[])
      and m.data between $2 and $3
      and m.conta_creditar::text = any($4::text[])
      and exists (select 1 from movto_map mp where mp.child = m.grid)
  )
  select b.empresa, b.data, b.conta,
         convert_to(coalesce(c.nome::text, ''), 'LATIN1')              as conta_nome,
         coalesce(sum(b.valor) filter (where b.tipo <> 'A'), 0)         as bruto,
         coalesce(sum(b.valor) filter (where b.tipo = 'T'), 0)          as taxa,
         coalesce(sum(b.valor) filter (where b.tipo = 'L'), 0)          as liquido,
         coalesce(sum(b.valor) filter (where b.tipo = 'A'), 0)          as ajuste,
         count(*) filter (where b.tipo = 'L')                           as qtd
  from b
  left join conta c on c.codigo = b.conta
  group by b.empresa, b.data, b.conta, c.nome`;

async function linhasAutosystem(supabase: any, asRedeId: string, empresas: number[], de: string, ate: string) {
  const { data: contas, error } = await supabase
    .from('as_rede_conta_categoria').select('codigo').eq('as_rede_id', asRedeId).eq('categoria', 'cartao_pix');
  if (error) throw new Error(`contas de cartão: ${error.message}`);
  const contasCartao = (contas || []).map((c: any) => String(c.codigo)).filter(Boolean);
  if (!contasCartao.length) {
    throw new Error('Nenhuma conta desta rede está classificada como Cartão/PIX. Classifique as contas em Parâmetros.');
  }
  const rede = await obterRede(supabase, asRedeId);
  const rows = await executarQuery(rede, SQL_AS, [empresas, de, ate, contasCartao], { encoding: 'SQL_ASCII' });
  return rows.map((row: any) => {
    const r = decodeRowText(row, new Set(['conta_nome']), 'windows-1252');
    return {
      empresa_codigo: Number(r.empresa), data: String(r.data instanceof Date ? r.data.toISOString() : r.data).slice(0, 10),
      cartao: String(r.conta), cartao_nome: String(r.conta_nome || '').trim() || null,
      bruto: num(r.bruto), taxa: num(r.taxa), liquido: num(r.liquido), ajuste: num(r.ajuste), qtd: num(r.qtd),
    };
  });
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405);
  if (!(await ehServidorOuAdmin(req))) return json({ error: 'Não autorizado' }, 403);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Body JSON inválido' }, 400); }
  const chaveApiId: string | null = body.chave_api_id || null;
  const asRedeId: string | null = body.as_rede_id || null;
  const de = String(body.data_de || '');
  const ate = String(body.data_ate || '');
  if (!!chaveApiId === !!asRedeId) return json({ error: 'Informe chave_api_id OU as_rede_id' }, 400);
  if (!ISO.test(de) || !ISO.test(ate) || de > ate) return json({ error: 'data_de/data_ate inválidos (YYYY-MM-DD)' }, 400);
  if (dias(de, ate) > MAX_DIAS) return json({ error: `No máximo ${MAX_DIAS} dias por chamada` }, 400);

  const supaUrl = Deno.env.get('SUPABASE_URL');
  const supaKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supaUrl || !supaKey) return json({ error: 'SUPABASE_URL/SERVICE_ROLE_KEY não configurados' }, 500);
  const supabase = createClient(supaUrl, supaKey, { auth: { persistSession: false } });

  try {
    // Empresas: as pedidas, limitadas às da rede (nunca confia na lista do body).
    const { data: cadastro, error: errEmp } = await supabase
      .from('clientes').select('empresa_codigo')
      .eq(chaveApiId ? 'chave_api_id' : 'as_rede_id', chaveApiId || asRedeId)
      .not('empresa_codigo', 'is', null);
    if (errEmp) throw new Error(`empresas: ${errEmp.message}`);
    const daRede = new Set((cadastro || []).map((c: any) => Number(c.empresa_codigo)).filter(Number.isFinite));
    const pedidas = Array.isArray(body.empresa_codigos) && body.empresa_codigos.length
      ? body.empresa_codigos.map(Number) : [...daRede];
    const empresas = [...new Set(pedidas.filter((e: number) => daRede.has(e)))] as number[];
    if (!empresas.length) return json({ ok: true, linhas: 0, meses: [], aviso: 'Nenhuma empresa da rede no pedido' });

    const linhas = chaveApiId
      ? await linhasWebposto(supabase, chaveApiId, empresas, de, ate)
      : await linhasAutosystem(supabase, asRedeId!, empresas, de, ate);

    // Substitui o intervalo: apaga o que havia e grava o novo.
    const col = chaveApiId ? 'chave_api_id' : 'as_rede_id';
    const { error: errDel } = await supabase.from('cci_cartao_liquidado_dia').delete()
      .eq(col, chaveApiId || asRedeId).in('empresa_codigo', empresas).gte('data', de).lte('data', ate);
    if (errDel) throw new Error(`apagar intervalo: ${errDel.message}`);
    const agora = new Date().toISOString();
    const rows = linhas
      .filter(l => [l.bruto, l.taxa, l.liquido, l.ajuste].some(v => Math.abs(v) >= 0.005))
      .map(l => ({
        chave_api_id: chaveApiId, as_rede_id: asRedeId, ...l,
        bruto: r2(l.bruto), taxa: r2(l.taxa), liquido: r2(l.liquido), ajuste: r2(l.ajuste), atualizado_em: agora,
      }));
    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error } = await supabase.from('cci_cartao_liquidado_dia').insert(rows.slice(i, i + CHUNK));
      if (error) throw new Error(`gravar lote ${i}: ${error.message}`);
    }

    // Meses cobertos por inteiro → importados (um registro por empresa).
    const meses = mesesCobertos(de, ate, hojeBR(-1));
    if (meses.length) {
      const porEmpMes = new Map<string, number>();
      rows.forEach(r => { const k = `${r.empresa_codigo}|${String(r.data).slice(0, 8)}01`; porEmpMes.set(k, (porEmpMes.get(k) || 0) + 1); });
      const { error: errDelM } = await supabase.from('cci_cartao_liquidado_mes').delete()
        .eq(col, chaveApiId || asRedeId).in('empresa_codigo', empresas).in('mes', meses);
      if (errDelM) throw new Error(`meses: ${errDelM.message}`);
      const marcas = empresas.flatMap(emp => meses.map(mes => ({
        chave_api_id: chaveApiId, as_rede_id: asRedeId, empresa_codigo: emp, mes,
        importado_em: agora, linhas: porEmpMes.get(`${emp}|${mes}`) || 0,
      })));
      const { error: errIns } = await supabase.from('cci_cartao_liquidado_mes').insert(marcas);
      if (errIns) throw new Error(`marcar meses: ${errIns.message}`);
    }

    return json({ ok: true, linhas: rows.length, empresas: empresas.length, meses, origem: body.origem || 'painel' });
  } catch (err) {
    return json({ error: 'Falha ao importar os cartões liquidados', detail: err instanceof Error ? err.message : String(err) }, 502);
  }
});
