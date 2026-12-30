// ============================================================
// Edge Function: nf-xml
//
// Manifestação de Notas — Fase 3 (XML da nota; migration 263, DECISIONS D32).
// Adaptado do produtos-buscar do NotaOK. Body: { acao, nf_id }.
//
//   xml_erp         → { xml } — Autosystem: XML completo da tabela nfe_xml (só o
//                     que tem <det>; o resumo chega antes da Ciência e não tem
//                     itens). Webposto não guarda o XML: { xml: null, motivo }.
//   vinculos_erp    → Autosystem: para o fornecedor (CNPJ) e os cProd do XML já
//                     importado, o produto e o fator que o ERP tem em produto_fornec
//                     (vale primeiro o depósito da loja da nota). Grava como sugestão
//                     (nf_xml_sugestoes_erp) e liga o que der.
//   ultimas_compras → Webposto: preço da última compra (COMPRA_ITEM, 180 dias) de
//                     cada produto conferido, pela "Ref." (codigo_interno). Só CCI.
//
// Só SELECT no Autosystem. Quem chama: admin, ou usuário cliente da empresa da
// nota com 'notas_fiscais' (xml_erp e vinculos_erp).
// ============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { claimsVerificados } from '../_shared/auth-jwt.ts';
import { obterRede, executarQuery } from '../_shared/autosystem-query.ts';
import { hojeBR } from '../_shared/dataBR.ts';
import { baixarXml, quemDaSessao } from '../_shared/sefaz.ts';
import { fetchQuality, origemQuality, COLUNAS_QUALITY, type RedeQuality } from '../_shared/quality.ts';

origemQuality('nf-xml');

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(body: unknown, status = 200) {
  const replacer = (_k: string, v: unknown) => (typeof v === 'bigint' ? Number(v) : v);
  return new Response(JSON.stringify(body, replacer), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}
class ErroHttp extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}

const LIMITE_QUALITY = 1500;
const semZeros = (v: unknown) => String(v ?? '').trim().replace(/^0+/, '');
const numero = (v: unknown) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

// Bytes vindos do Postgres do cliente (TCP: Uint8Array; HTTPS: {type:'Buffer'}; ou hex).
function bytesDe(v: unknown): Uint8Array | null {
  if (v instanceof Uint8Array) return v;
  if (v && typeof v === 'object' && (v as any).type === 'Buffer' && Array.isArray((v as any).data)) return new Uint8Array((v as any).data);
  if (typeof v === 'string' && /^\\x[0-9a-f]*$/i.test(v)) {
    const hex = v.slice(2);
    const b = new Uint8Array(hex.length / 2);
    for (let i = 0; i < b.length; i++) b[i] = parseInt(hex.substr(i * 2, 2), 16);
    return b;
  }
  return null;
}
function texto(v: unknown, encoding: 'utf-8' | 'windows-1252' = 'windows-1252'): string {
  const b = bytesDe(v);
  if (!b) return v == null ? '' : String(v);
  if (encoding === 'utf-8') {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { /* cai no 1252 */ }
  }
  return new TextDecoder('windows-1252').decode(b);
}

// ─── Autorização: admin, ou cliente da empresa da nota com notas_fiscais ─────
async function autorizar(req: Request, nota: any, cliente: any, soCci: boolean) {
  const c = await claimsVerificados(req);
  if (c?.cci_tipo === 'admin') return;
  if (soCci) throw new ErroHttp(403, 'Só a CCI pode usar esta ação.');
  if (c?.cci_tipo !== 'cliente') throw new ErroHttp(401, 'Sessão inválida. Entre de novo.');
  const perms: string[] = Array.isArray(c.cci_permissoes) ? c.cci_permissoes : [];
  if (!perms.includes('notas_fiscais')) throw new ErroHttp(403, 'Sem permissão para Notas Fiscais.');
  const daRede = (cliente.chave_api_id && String(c.chave_api_id || '') === cliente.chave_api_id)
    || (cliente.as_rede_id && String(c.as_rede_id || '') === cliente.as_rede_id);
  if (!daRede) throw new ErroHttp(403, 'Nota de outra rede.');
  const permitidas = c.empresas_permitidas;
  if (Array.isArray(permitidas) && permitidas.length > 0 && !permitidas.map(String).includes(String(nota.cliente_id))) {
    throw new ErroHttp(403, 'Empresa não autorizada para este usuário.');
  }
}

// ─── Autosystem ─────────────────────────────────────────────────────────────
async function xmlAutosystem(rede: any, chave: string): Promise<string | null> {
  const rows = await executarQuery(rede, `
    select convert_to(x.fonte_xml, current_setting('server_encoding')) as xml
      from nfe_xml x
      join nfe n on n.grid = x.nfe
     where n.chave_acesso = $1
       and position('<det' in x.fonte_xml) > 0
     order by x.grid desc
     limit 1
  `, [chave]);
  if (!rows.length) return null;
  const xml = texto(rows[0].xml, 'utf-8');
  return xml || null;
}

async function vinculosAutosystem(rede: any, cnpj: string, codigos: string[], empresaCodigo: number | null) {
  const cnpjDig = String(cnpj || '').replace(/\D/g, '');
  const lista = [...new Set(codigos.map(semZeros).filter(Boolean))];
  if (!cnpjDig || !lista.length) return [];
  const linhas = await executarQuery(rede, `
    select pf.codigo, p.codigo as produto_codigo, convert_to(coalesce(p.nome, ''), 'LATIN1') as produto_nome,
           pf.qtde_unid, coalesce(e.codigo = $3::int, false) as da_loja
      from produto_fornec pf
      join pessoa f   on f.grid = pf.fornecedor
      join produto p  on p.grid = pf.produto
      left join deposito d on d.grid = pf.deposito
      left join empresa e  on e.grid = d.empresa
     where translate(coalesce(f.cpf, ''), './- ', '') = $1
       and ltrim(pf.codigo, '0') = any($2::text[])`, [cnpjDig, lista, empresaCodigo], { encoding: 'SQL_ASCII' });

  const porCodigo = new Map<string, any[]>();
  for (const l of linhas as any[]) {
    const k = semZeros(l.codigo);
    if (!porCodigo.has(k)) porCodigo.set(k, []);
    porCodigo.get(k)!.push(l);
  }
  const saida: { codigo_fornecedor: string; codigo: string; descricao: string; fator: number }[] = [];
  for (const [k, todas] of porCodigo) {
    const daLoja = todas.filter((l) => l.da_loja === true);
    const candidatas = daLoja.length ? daLoja : todas;
    const produtos = new Set(candidatas.map((l) => String(l.produto_codigo)));
    if (produtos.size !== 1) continue;                      // lojas discordam: não sugere
    const cont = new Map<number, number>();
    for (const l of candidatas) { const f = Number(l.qtde_unid) > 0 ? Number(l.qtde_unid) : 1; cont.set(f, (cont.get(f) || 0) + 1); }
    const fator = [...cont.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
    saida.push({ codigo_fornecedor: k, codigo: String(candidatas[0].produto_codigo), descricao: texto(candidatas[0].produto_nome), fator });
  }
  return saida;
}

// ─── Webposto (Quality) ─────────────────────────────────────────────────────
async function quality(rede: RedeQuality, endpoint: string, params: Record<string, unknown>) {
  const todos: any[] = [];
  let ultimo = 0;
  for (let pagina = 0; pagina < 200; pagina++) {
    const qp = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, limite: LIMITE_QUALITY })) if (v != null && v !== '') qp.set(k, String(v));
    if (ultimo > 0) qp.set('ultimoCodigo', String(ultimo));
    const res = await fetchQuality(rede, `${endpoint}?${qp}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`Quality ${endpoint} respondeu HTTP ${res.status}`);
    const data = await res.json();
    const lote = (data?.resultados || []) as any[];
    todos.push(...lote);
    if (lote.length < LIMITE_QUALITY || !data?.ultimoCodigo) break;
    ultimo = data.ultimoCodigo;
  }
  return todos;
}

// Quantas unidades vêm na embalagem de compra ("Agrupado" da Nota de Entrada).
// O nome do campo não é documentado: procura os prováveis; sem ele, total ÷ quantidade.
const CAMPOS_AGRUPADO = ['agrupado', 'quantidadeAgrupada', 'quantidadeAgrupado', 'quantidadeEmbalagem', 'qtdEmbalagem',
  'quantidadePorEmbalagem', 'unidadesEmbalagem', 'fatorConversao', 'fatorConversaoCompra', 'fator', 'embalagem', 'conversao'];
function agrupadoDe(i: any): number {
  const chaves = Object.keys(i || {});
  for (const nome of CAMPOS_AGRUPADO) {
    const k = chaves.find((x) => x.toLowerCase() === nome.toLowerCase());
    if (k && numero(i[k]) > 0) return numero(i[k]);
  }
  const total = numero(i?.quantidadeTotal ?? i?.qtdTotal ?? i?.quantidadeEstoque);
  const qtd = numero(i?.quantidade);
  return total > 0 && qtd > 0 && total !== qtd ? total / qtd : 0;
}

async function ultimasComprasWebposto(supabase: any, nota: any, cliente: any) {
  const { data: chave } = await supabase.from('chaves_api').select(COLUNAS_QUALITY).eq('id', cliente.chave_api_id).maybeSingle();
  if (!chave?.chave) throw new ErroHttp(412, 'Rede Webposto sem chave da API Quality.');
  if (cliente.empresa_codigo == null) throw new ErroHttp(412, 'Empresa sem código Webposto.');

  const { data: produtos } = await supabase.from('nf_manifestacao_produto').select('codigo_interno').eq('nf_manifestacao_id', nota.id);
  const refs = new Set((produtos || []).map((p: any) => semZeros(p.codigo_interno)).filter(Boolean));
  if (!refs.size) return {};

  // A compra usa o código interno da API; o portal guarda a "Ref." (referenciaCodigo).
  const catalogo = await quality(chave, 'PRODUTO', {});
  const refPorCodigo = new Map<string, string>();
  for (const p of catalogo) {
    const ref = semZeros(p.referenciaCodigo ?? p.produtoCodigoExterno);
    if (p.codigo != null && ref && refs.has(ref)) refPorCodigo.set(String(p.codigo), ref);
  }
  if (!refPorCodigo.size) return {};

  const itens = await quality(chave, 'COMPRA_ITEM', {
    empresaCodigo: cliente.empresa_codigo, dataInicial: hojeBR(-180), dataFinal: hojeBR(),
  });
  const excluir = new Set([nota.compra_codigo, nota.lancada_erp_ref].filter((v) => v != null).map(String));
  const ultima: Record<string, any> = {};
  for (const i of itens) {
    const ref = refPorCodigo.get(String(i.produtoCodigo ?? ''));
    if (!ref) continue;
    if (excluir.has(String(i.compraCodigo ?? ''))) continue;          // não compara com a própria nota
    const preco = numero(i.precoCompra ?? i.precoCusto);
    if (!(preco > 0)) continue;
    const data = String(i.dataEntrada ?? i.dataMovimento ?? '').slice(0, 10);
    const atual = ultima[ref];
    if (atual && !(data > atual.data || (data === atual.data && String(i.compraCodigo ?? '') > String(atual.compra ?? '')))) continue;
    const ag = agrupadoDe(i);
    ultima[ref] = {
      preco, data, unidade: i.unidadeCompra ?? i.unidade ?? null,
      compra: i.compraCodigo != null ? String(i.compraCodigo) : null,
      agrupado: ag || null, preco_unidade: ag > 0 ? preco / ag : null,
    };
  }
  return ultima;
}

// ─── Handler ────────────────────────────────────────────────────────────────
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Body JSON inválido' }, 400); }
  const acao = String(body?.acao || '');
  const nfId = String(body?.nf_id || '');
  if (!['xml_erp', 'vinculos_erp', 'ultimas_compras'].includes(acao)) return json({ error: 'Ação inválida' }, 400);
  if (!/^[0-9a-f-]{36}$/i.test(nfId)) return json({ error: 'nf_id inválido' }, 400);

  const supaUrl = Deno.env.get('SUPABASE_URL');
  const supaKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supaUrl || !supaKey) return json({ error: 'SUPABASE_URL/SERVICE_ROLE_KEY não configurados' }, 500);
  const supabase = createClient(supaUrl, supaKey, { auth: { persistSession: false } });

  try {
    // Sessão válida ANTES de procurar a nota (não revela se um id existe).
    const sessao = await claimsVerificados(req);
    if (!['admin', 'cliente'].includes(String(sessao?.cci_tipo || ''))) throw new ErroHttp(401, 'Sessão inválida. Entre de novo.');

    const { data: nota, error } = await supabase.from('nf_manifestacao')
      .select('id, cliente_id, chave_documento, cnpj_fornecedor, empresa_codigo, compra_codigo, lancada_erp_ref')
      .eq('id', nfId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!nota) throw new ErroHttp(404, 'Nota não encontrada.');
    const { data: cliente } = await supabase.from('clientes')
      .select('id, chave_api_id, as_rede_id, empresa_codigo').eq('id', nota.cliente_id).maybeSingle();
    if (!cliente) throw new ErroHttp(404, 'Empresa da nota não encontrada.');

    await autorizar(req, nota, cliente, acao === 'ultimas_compras');

    if (acao === 'xml_erp') {
      // Autosystem: 1º o XML que o ERP já baixou (nfe_xml). Webposto não guarda.
      // Depois (fase 4): a SEFAZ, com o certificado A1 da empresa, se a CCI tiver.
      let motivoErp = 'O Webposto não guarda o XML da nota.';
      if (cliente.as_rede_id) {
        const rede = await obterRede(supabase, cliente.as_rede_id);
        const xml = await xmlAutosystem(rede, String(nota.chave_documento).replace(/\D/g, ''));
        if (xml) return json({ xml, origem: 'erp' });
        motivoErp = 'O Autosystem ainda não tem o XML completo desta nota (ele chega depois da Ciência da Operação).';
      }
      const sefaz = await baixarXml(supabase, nota.id, await quemDaSessao(supabase, req)).catch((e) => ({ xml: null, motivo: (e as Error).message, sem_certificado: false }));
      if (sefaz.xml) return json({ xml: sefaz.xml, origem: 'sefaz' });
      return json({
        xml: null,
        motivo: sefaz.sem_certificado
          ? `${motivoErp} Use o XML anexado ou envie o arquivo (a CCI não tem o certificado digital desta empresa).`
          : `${motivoErp} SEFAZ: ${sefaz.motivo}`,
      });
    }

    if (acao === 'vinculos_erp') {
      if (!cliente.as_rede_id) return json({ sugeridos: 0, motivo: 'erp' });
      const { data: xmlItens } = await supabase.from('nf_manifestacao_xml_item')
        .select('n_item, codigo_fornecedor').eq('nf_manifestacao_id', nota.id);
      if (!xmlItens?.length) return json({ sugeridos: 0, motivo: 'sem_xml' });
      const rede = await obterRede(supabase, cliente.as_rede_id);
      const vinculos = await vinculosAutosystem(rede, nota.cnpj_fornecedor || '',
        xmlItens.map((x: any) => String(x.codigo_fornecedor || '')),
        nota.empresa_codigo != null ? Number(nota.empresa_codigo) : (cliente.empresa_codigo != null ? Number(cliente.empresa_codigo) : null));
      const porCodigo = new Map(vinculos.map((v) => [v.codigo_fornecedor, v]));
      const itens = xmlItens.flatMap((x: any) => {
        const v = porCodigo.get(semZeros(x.codigo_fornecedor));
        return v ? [{ n_item: x.n_item, codigo: v.codigo, descricao: v.descricao, fator: v.fator }] : [];
      });
      const { data, error: e2 } = await supabase.rpc('nf_xml_sugestoes_erp', { p_nf: nota.id, p_itens: itens });
      if (e2) throw new Error(e2.message);
      return json(data);
    }

    // ultimas_compras
    if (!cliente.chave_api_id) return json({ compras: {}, motivo: 'Comparação de preço disponível só para o Webposto.' });
    return json({ compras: await ultimasComprasWebposto(supabase, nota, cliente) });
  } catch (e) {
    const msg = (e as Error).message || String(e);
    return json({ error: msg }, e instanceof ErroHttp ? e.status : 502);
  }
});
