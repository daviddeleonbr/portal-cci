// ============================================================
// Edge Function: nf-usuario-lancamento
//
// Cobrança do BPO (migration 274, DECISIONS D39): descobre QUEM lançou, no
// sistema de gestão, as notas de UMA empresa já marcadas como lançadas num
// período — a cobrança só conta as lançadas por usuário da CCI.
//
//   Webposto   → auditoria da Quality (V1/AUDITORIA, origem RETAGUARDA): a
//                inclusão da "Nota Entrada" traz a chave e o "Usuário Inclusão".
//                O endpoint COMPRA (usado na sincronização) não informa usuário.
//   Autosystem → usuário do lançamento contábil da nota (lancto.usuario, pelo
//                mlid da nota_fiscal ligada à nfe). Só SELECT.
//
// Grava com a RPC que já existe (nf_marcar_erp): lancada_erp_usuario e, quando a
// nota ainda não tinha, a data de entrada. Só mexe em notas JÁ lançadas e ainda
// sem usuário — rodar de novo não refaz o que já achou.
//
// Body: { cliente_id, data_de, data_ate, dia_max? }
//   dia_max: continua uma busca que não terminou (Webposto), a partir desse dia
//   para trás — a resposta devolve `proximo_dia` enquanto houver o que consultar.
// Quem chama: admin da CCI nível 3 ou com a permissão 'contratos', que enxergue a
// empresa (mesma regra de cci_cobranca_pode).
// ============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { claimsVerificados } from '../_shared/auth-jwt.ts';
import { obterRede, executarQuery, decodeRowText } from '../_shared/autosystem-query.ts';
import { hojeBR, isoDataBR } from '../_shared/dataBR.ts';
import { usuariosDasNotasEntrada } from '../_shared/auditoriaNotaEntrada.js';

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
const MAX_DIAS = 60;                 // dias de auditoria por chamada (do mais recente para trás)
const MAX_PERIODO = 62;              // dias do período pedido
const ORCAMENTO_MS = 110_000;        // para antes do limite da Edge Function
const DIA = 864e5;
const soDigitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');
const somaDias = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DIA).toISOString().slice(0, 10);
// instante → 'YYYY-MM-DDTHH:MM:SS-03:00' (o Brasil não tem horário de verão)
const fmtBR = (ms: number) => new Date(ms - 3 * 3600_000).toISOString().slice(0, 19) + '-03:00';

async function emParalelo<T, R>(itens: T[], limite: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const saida: R[] = new Array(itens.length);
  let i = 0;
  const trabalhador = async () => { while (i < itens.length) { const k = i++; saida[k] = await fn(itens[k]); } };
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, trabalhador));
  return saida;
}

// ─── Autorização: mesma regra de cci_cobranca_pode (273) ────────────────────
async function autorizar(supabase: any, req: Request, cliente: any) {
  const c = await claimsVerificados(req);
  if (c?.cci_tipo !== 'admin') throw new ErroHttp(403, 'Só a CCI identifica quem lançou as notas.');
  const nivel = Number(c.cci_nivel_admin) || 1;
  const perms: string[] = Array.isArray(c.cci_permissoes) ? c.cci_permissoes : [];
  if (nivel !== 3 && !perms.includes('contratos')) throw new ErroHttp(403, 'Sem permissão para a cobrança do BPO.');
  if (nivel !== 1) return;
  // N1 pode ter as redes restritas (238): confere a empresa contra a restrição gravada
  const { data: u, error } = await supabase.from('cci_usuarios_sistema').select('acesso_redes').eq('id', c.cci_usuario_id).maybeSingle();
  if (error || !u) throw new ErroHttp(403, 'Usuário não encontrado.');
  const a = u.acesso_redes;
  if (a == null) return;
  const tem = (lista: unknown, id: unknown) => Array.isArray(lista) && !!id && lista.map(String).includes(String(id));
  if (!tem(a.empresas, cliente.id) && !tem(a.chaves_api, cliente.chave_api_id) && !tem(a.as_redes, cliente.as_rede_id)) {
    throw new ErroHttp(403, 'Empresa fora das redes liberadas para este usuário.');
  }
}

// ─── Notas lançadas do período ainda sem usuário ────────────────────────────
// Mesmo critério de data de bpo_cobranca_notas: entrada no ERP ou, sem ela, o dia
// (de Brasília) em que o portal registrou o lançamento.
async function notasSemUsuario(supabase: any, clienteId: string, de: string, ate: string) {
  const filtro = `and(lancada_erp_data.gte.${de},lancada_erp_data.lte.${ate}),` +
    `and(lancada_erp_data.is.null,lancada_em.gte.${de}T03:00:00Z,lancada_em.lt.${somaDias(ate, 1)}T03:00:00Z)`;
  const lista: any[] = [];
  for (let i = 0; i < 20; i++) {
    const { data, error } = await supabase.from('nf_manifestacao')
      .select('id, chave_documento, data_emissao, lancada_erp_data, lancada_em')
      .eq('cliente_id', clienteId).eq('status_portal', 'lancada').is('lancada_erp_usuario', null)
      .or(filtro).order('id').range(i * 1000, i * 1000 + 999);
    if (error) throw new Error(error.message);
    lista.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return lista.filter((n) => soDigitos(n.chave_documento).length === 44);
}

// ─── Webposto: auditoria da Quality ─────────────────────────────────────────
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
  // janela cheia: a API não pagina — divide ao meio (até ~20 min por janela)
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

async function buscarWebposto(supabase: any, cliente: any, notas: any[], inicio: number, diaMax: string | null) {
  const { data: chave, error } = await supabase.from('chaves_api').select('chave, url_base').eq('id', cliente.chave_api_id).maybeSingle();
  if (error || !chave?.chave) throw new ErroHttp(412, 'Rede Webposto sem chave da API Quality.');
  if (cliente.empresa_codigo == null) throw new ErroHttp(412, 'Empresa sem código Webposto.');
  const urlBase = String(chave.url_base || 'https://web.qualityautomacao.com.br/INTEGRACAO').replace(/\/+$/, '');

  // Dias a consultar: a inclusão acontece entre a emissão da nota (ou 2 dias antes
  // da data de entrada informada) e o dia em que o portal viu o lançamento.
  const hoje = hojeBR();
  const dias = new Set<string>();
  for (const n of notas) {
    const visto = isoDataBR(new Date(n.lancada_em || Date.now()));
    const fim = visto > hoje ? hoje : visto;
    let ini = n.lancada_erp_data ? somaDias(n.lancada_erp_data, -2) : (n.data_emissao || somaDias(fim, -30));
    if (n.data_emissao && ini < n.data_emissao) ini = n.data_emissao;
    if (ini > fim) ini = fim;
    for (let d = ini, k = 0; d <= fim && k < 400; d = somaDias(d, 1), k++) dias.add(d);
  }
  // do mais recente para trás; numa continuação, só os dias que ainda não foram consultados
  const ordenados = [...dias].filter((d) => !diaMax || d <= diaMax).sort().reverse();
  const consultar = ordenados.slice(0, MAX_DIAS);

  const faltam = new Set(notas.map((n) => soDigitos(n.chave_documento)));
  const achados = new Map<string, any>();
  let consultados = 0;
  for (let i = 0; i < consultar.length && faltam.size > 0; i += 10) {
    if (Date.now() - inicio > ORCAMENTO_MS) break;
    const bloco = consultar.slice(i, i + 10);
    const listas = await emParalelo(bloco, 5, (d) => {
      const de = Date.parse(`${d}T00:00:00-03:00`);
      return auditoria(urlBase, chave.chave, cliente.empresa_codigo, de, de + DIA - 1000);
    });
    consultados += bloco.length;
    // blocos vão do mais recente para o mais antigo: a primeira inclusão achada é a última feita
    for (const [k, v] of usuariosDasNotasEntrada(listas.flat())) {
      if (faltam.has(k)) { achados.set(k, v); faltam.delete(k); }
    }
  }
  // ainda há nota sem usuário e dia por consultar: devolve de onde continuar
  const proximo = faltam.size && consultados < ordenados.length ? ordenados[consultados] : null;
  return { achados, dias_consultados: consultados, proximo_dia: proximo };
}

// ─── Autosystem: usuário do lançamento contábil da nota ─────────────────────
const SQL_USUARIO_AS = `
  select n.chave_acesso as chave,
         convert_to(coalesce((select l.usuario from lancto l
                               where l.mlid = nf.mlid and coalesce(l.usuario, '') <> ''
                               order by l.grid limit 1), ''), 'LATIN1') as usuario,
         to_char((select min(l.data) from lancto l where l.mlid = nf.mlid), 'YYYY-MM-DD') as data_entrada
    from nfe n
    join nota_fiscal nf on nf.grid = n.nota_fiscal
   where n.chave_acesso = any($1::text[])
`;

async function buscarAutosystem(supabase: any, cliente: any, notas: any[]) {
  const rede = await obterRede(supabase, cliente.as_rede_id);
  const chaves = [...new Set(notas.map((n) => soDigitos(n.chave_documento)))];
  const achados = new Map<string, any>();
  for (let i = 0; i < chaves.length; i += 300) {
    const brutas = await executarQuery(rede, SQL_USUARIO_AS, [chaves.slice(i, i + 300)], { encoding: 'SQL_ASCII' });
    for (const b of brutas) {
      const r: any = decodeRowText(b, new Set(['usuario']), 'windows-1252');
      const usuario = String(r.usuario || '').trim();
      if (usuario) achados.set(soDigitos(r.chave), { usuario: usuario.slice(0, 120), data_entrada: ISO.test(r.data_entrada || '') ? r.data_entrada : null });
    }
  }
  return { achados, dias_consultados: 0, proximo_dia: null as string | null };
}

// ─── Handler ────────────────────────────────────────────────────────────────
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
    if (!cliente || (!cliente.chave_api_id && !cliente.as_rede_id)) throw new ErroHttp(404, 'Empresa não encontrada.');
    await autorizar(supabase, req, cliente);

    const notas = await notasSemUsuario(supabase, clienteId, de, ate);
    if (!notas.length) return json({ ok: true, pendentes: 0, identificadas: 0, sem_identificacao: 0, dias_consultados: 0, proximo_dia: null });

    const r = cliente.chave_api_id ? await buscarWebposto(supabase, cliente, notas, inicio, diaMax) : await buscarAutosystem(supabase, cliente, notas);

    const linhas = notas.map((n) => {
      const a = r.achados.get(soDigitos(n.chave_documento));
      // a data de entrada só é gravada quando a nota ainda não tinha (não muda o que a sincronização já trouxe)
      return a ? { id: n.id, usuario: a.usuario, ...(n.lancada_erp_data || !a.data_entrada ? {} : { data_entrada: a.data_entrada }) } : null;
    }).filter(Boolean) as any[];
    for (let i = 0; i < linhas.length; i += 300) {
      const { error: e } = await supabase.rpc('nf_marcar_erp', { p_lancadas: linhas.slice(i, i + 300), p_nao: [] });
      if (e) throw new Error('Gravar quem lançou: ' + e.message);
    }

    const sem = notas.length - linhas.length;
    return json({ ok: true, pendentes: notas.length, identificadas: linhas.length, sem_identificacao: sem,
      dias_consultados: r.dias_consultados, proximo_dia: r.proximo_dia, ms: Date.now() - inicio });
  } catch (e) {
    const msg = (e as Error).message || String(e);
    console.error('[nf-usuario-lancamento]', msg);
    return json({ error: msg }, e instanceof ErroHttp ? e.status : 502);
  }
});
