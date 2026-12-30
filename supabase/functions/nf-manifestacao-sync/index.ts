// ============================================================
// Edge Function: nf-manifestacao-sync
//
// Manifestação de Notas — sincronização NO SERVIDOR de UMA rede (migration 261,
// DECISIONS D30; adaptado do NotaOK). Substitui a sincronização que rodava no
// navegador (cliente clicando "Sincronizar" / admin abrindo a fila).
//
//   1) Busca as notas a manifestar na origem:
//        Webposto   → Quality NOTA_MANIFESTACAO, por empresa (padrão 90 dias).
//        Autosystem → nfe_manifestacao com nfe_evento = 0 (só SELECT), rede
//                     inteira; cada nota vai para a empresa pelo CNPJ → código →
//                     empresa única. Sem dono numa rede com várias empresas: vai
//                     para nao_atribuidas (mostrado na fila da CCI).
//   2) nf_sync_upsert: cria as novas (pendente) e atualiza as existentes.
//   3) Confere no ERP quais já têm entrada (período + em aberto de até 1 ano):
//        Webposto   → COMPRA (chaveDocumento) ou compra_codigo da manifestação (0 = sem compra);
//        Autosystem → nfe.nota_fiscal preenchida ou Confirmação (210200).
//      nf_marcar_erp grava e LANÇA sozinha as que achou (lancada_origem='erp').
//   4) Grava a situação em nf_manifestacao_sync_rede.
//
// Body: { chave_api_id | as_rede_id, data_de?, data_ate?, origem? }
// Quem chama: pg_cron (service_role), admin, ou usuário cliente DA REDE com a
// permissão 'notas_fiscais' (botão "Sincronizar").
// ============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ehServidorOuAdmin } from '../_shared/autorizar-servidor.ts';
import { claimsVerificados } from '../_shared/auth-jwt.ts';
import { obterRede, executarQuery, decodeRowText } from '../_shared/autosystem-query.ts';
import { hojeBR } from '../_shared/dataBR.ts';
import { cienciaAutomatica } from '../_shared/sefaz.ts';
import { fetchQuality, origemQuality, COLUNAS_QUALITY, type RedeQuality } from '../_shared/quality.ts';

origemQuality('nf-manifestacao-sync');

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

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const LIMITE_QUALITY = 1500;
const EVENTO_CONFIRMACAO = 210200;
const MAX_NAO_ATRIBUIDAS = 200;
const soDigitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const dataISO = (v: unknown): string | null => {
  if (!v) return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return br ? `${br[3]}-${br[2]}-${br[1]}` : null;
};

// Executa `fn` em no máximo `limite` itens por vez.
async function emParalelo<T, R>(itens: T[], limite: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const saida: R[] = new Array(itens.length);
  let i = 0;
  const trabalhador = async () => { while (i < itens.length) { const k = i++; saida[k] = await fn(itens[k]); } };
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, trabalhador));
  return saida;
}

// Lotes para RPC (payload menor, sem estourar o statement timeout).
async function emLotes<T>(itens: T[], tamanho: number, fn: (lote: T[]) => Promise<void>) {
  for (let i = 0; i < itens.length; i += tamanho) await fn(itens.slice(i, i + tamanho));
}

// ─── Autorização ────────────────────────────────────────────────────────────
async function autorizar(req: Request, chaveApiId: string | null, asRedeId: string | null) {
  if (await ehServidorOuAdmin(req)) return;
  const c = await claimsVerificados(req);
  if (c?.cci_tipo !== 'cliente') throw new ErroHttp(401, 'Sessão inválida. Entre de novo.');
  const perms: string[] = Array.isArray(c.cci_permissoes) ? c.cci_permissoes : [];
  if (!perms.includes('notas_fiscais')) throw new ErroHttp(403, 'Sem permissão para Notas Fiscais.');
  const daRede = chaveApiId ? String(c.chave_api_id || '') === chaveApiId : String(c.as_rede_id || '') === asRedeId;
  if (!daRede) throw new ErroHttp(403, 'Rede não autorizada para este usuário.');
}

// ─── Webposto (Quality) ─────────────────────────────────────────────────────
async function quality(rede: RedeQuality, endpoint: string, params: Record<string, unknown>) {
  const todos: any[] = [];
  let ultimo = 0;
  for (let pagina = 0; pagina < 200; pagina++) {
    const qp = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, limite: LIMITE_QUALITY })) {
      if (v !== undefined && v !== null && v !== '') qp.set(k, String(v));
    }
    if (ultimo > 0) qp.set('ultimoCodigo', String(ultimo));
    let data: any = null;
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      const res = await fetchQuality(rede, `${endpoint}?${qp}`, { signal: AbortSignal.timeout(60_000) });
      if (res.status === 401 || res.status === 403) throw new Error('Chave da API Quality inválida ou sem permissão.');
      if (res.ok) { data = await res.json(); break; }
      if (res.status < 500 || tentativa === 3) throw new Error(`Quality ${endpoint} respondeu HTTP ${res.status}`);
      await new Promise((r) => setTimeout(r, 700 * tentativa));
    }
    const lote = (data?.resultados || []) as any[];
    todos.push(...lote);
    if (lote.length < LIMITE_QUALITY || !data?.ultimoCodigo) break;
    ultimo = data.ultimoCodigo;
  }
  return todos;
}

// Quem lançou a compra (a API não documenta o campo: tenta os nomes usuais).
const CAMPOS_USUARIO = ['usuarioNome', 'nomeUsuario', 'ultimoUsuarioAlteracao', 'usuarioAlteracao', 'usuarioLancamento',
  'usuarioInclusao', 'usuarioCadastro', 'nomeFuncionario', 'funcionarioNome', 'responsavel', 'usuario'];
function usuarioDaCompra(c: any): string | null {
  const chaves = Object.keys(c || {});
  for (const nome of CAMPOS_USUARIO) {
    const k = chaves.find((x) => x.toLowerCase() === nome.toLowerCase());
    const v = k ? c[k] : null;
    if (v && typeof v === 'object') { const n = v.nome ?? v.descricao; if (n) return String(n); continue; }
    if (v != null && String(v).trim() && !/^\d+$/.test(String(v).trim())) return String(v).trim().slice(0, 120);
  }
  return null;
}

async function origemWebposto(supabase: any, chaveApiId: string, dataDe: string, dataAte: string) {
  const { data: chave, error } = await supabase.from('chaves_api').select(`${COLUNAS_QUALITY}, ativo`).eq('id', chaveApiId).maybeSingle();
  if (error || !chave) throw new ErroHttp(404, 'Rede Webposto não encontrada.');
  if (!chave.chave) throw new ErroHttp(412, 'Rede Webposto sem chave da API Quality.');

  const { data: empresas, error: e2 } = await supabase.from('clientes')
    .select('id, nome, empresa_codigo').eq('chave_api_id', chaveApiId).eq('status', 'ativo').not('empresa_codigo', 'is', null);
  if (e2) throw new Error(e2.message);
  if (!empresas?.length) throw new ErroHttp(412, 'Nenhuma empresa ativa com código Webposto nesta rede.');

  const porEmpresa = await emParalelo(empresas as any[], 4, (e) =>
    quality(chave, 'NOTA_MANIFESTACAO', { empresaCodigo: e.empresa_codigo, dataInicial: dataDe, dataFinal: dataAte }));

  const linhas: any[] = [];
  let ignoradas = 0;
  (empresas as any[]).forEach((e, idx) => {
    for (const r of porEmpresa[idx]) {
      const chaveNf = soDigitos(r.chaveDocumento);
      if (!chaveNf) { ignoradas++; continue; }
      linhas.push({
        cliente_id: e.id,
        empresa_codigo: num(r.empresaCodigo) ?? e.empresa_codigo,
        chave: chaveNf,
        cnpj_fornecedor: r.cnpjFornecedor || null,
        razao_social_fornecedor: r.razaoSocialFornecedor || null,
        data_emissao: dataISO(r.dataEmissao),
        valor: num(r.valor),
        situacao_manifestacao: num(r.situacaoManifestacao),
        manifestacao_codigo: num(r.manifestacaoCodigo),
        compra_codigo: num(r.compraCodigo) || null,   // 0 = ainda sem compra no Webposto
        codigo_quality: num(r.codigo),
        protocolo_manifestacao: r.protocoloManifestacao || null,
        motivo_manifestacao: r.motivoManifestacao || null,
        dados_origem: {},
      });
    }
  });

  // Conferência no ERP: compras desde a nota pendente mais antiga.
  const verificarErp = async (pendentes: any[]) => {
    const desde = pendentes.reduce((m: string, n: any) => (n.data_emissao && n.data_emissao < m ? n.data_emissao : m), dataDe);
    const comPendencia = (empresas as any[]).filter((e) => pendentes.some((n) => n.cliente_id === e.id));
    const listas = await emParalelo(comPendencia, 4, (e) =>
      quality(chave, 'COMPRA', { empresaCodigo: e.empresa_codigo, dataInicial: desde, dataFinal: hojeBR() }));
    const compras = new Map<string, any>();
    for (const lista of listas) for (const c of lista) { const k = soDigitos(c.chaveDocumento); if (k) compras.set(k, c); }

    const sim: any[] = [];
    const nao: string[] = [];
    for (const n of pendentes) {
      const c = compras.get(soDigitos(n.chave_documento));
      if (c) {
        sim.push({
          id: n.id,
          ref: c.compraCodigo != null ? String(c.compraCodigo) : (c.codigo != null ? String(c.codigo) : null),
          usuario: usuarioDaCompra(c),
          data_entrada: dataISO(c.dataEntrada) || dataISO(c.dataMovimento),
        });
      } else if (Number(n.compra_codigo) > 0) {   // 0 não é compra (D45)
        sim.push({ id: n.id, ref: String(n.compra_codigo) });   // a própria manifestação já liga à compra
      } else {
        nao.push(n.id);
      }
    }
    return { sim, nao };
  };

  return { empresas: empresas as any[], linhas, ignoradas, naoAtribuidas: [] as any[], verificarErp };
}

// ─── Autosystem ─────────────────────────────────────────────────────────────
const SQL_A_MANIFESTAR = `
  select
    m.grid                                              as manifestacao_grid,
    e.codigo                                            as empresa_codigo,
    convert_to(coalesce(e.nome::text, ''),  'LATIN1')   as empresa_nome,
    e.cpf                                               as empresa_cnpj,
    n.chave_acesso                                      as chave,
    convert_to(coalesce(r.emitente_nome, ''), 'LATIN1') as emitente_nome,
    r.emitente_cpf                                      as emitente_cnpj,
    r.valor,
    r.data_emissao,
    m.situacao_nfe,
    m.nfe_evento
  from nfe_manifestacao m
  left join nfe        n on n.grid = m.nfe
  left join nfe_resumo r on r.nfe  = m.nfe
  left join empresa    e on e.grid = r.empresa
  where m.nfe_evento = 0
    and m.situacao_nfe is distinct from 3
    and m.visualiza is distinct from false
  order by r.data_emissao desc nulls last
`;

async function origemAutosystem(supabase: any, asRedeId: string) {
  const rede = await obterRede(supabase, asRedeId);
  const { data: empresas, error } = await supabase.from('clientes')
    .select('id, nome, cnpj, empresa_codigo').eq('as_rede_id', asRedeId).eq('status', 'ativo');
  if (error) throw new Error(error.message);
  if (!empresas?.length) throw new ErroHttp(412, 'Nenhuma empresa ativa nesta rede.');

  const porCnpj = new Map<string, string>();
  const porCodigo = new Map<string, string>();
  for (const e of empresas as any[]) {
    if (soDigitos(e.cnpj)) porCnpj.set(soDigitos(e.cnpj), e.id);
    if (e.empresa_codigo != null) porCodigo.set(String(e.empresa_codigo), e.id);
  }
  const unica = empresas.length === 1 ? empresas[0].id : null;

  const brutas = await executarQuery(rede, SQL_A_MANIFESTAR, [], { encoding: 'SQL_ASCII' });
  const remotas = brutas.map((r) => decodeRowText(r, new Set(['empresa_nome', 'emitente_nome']), 'windows-1252'));

  const linhas: any[] = [];
  const naoAtribuidas: any[] = [];
  let ignoradas = 0;
  for (const r of remotas as any[]) {
    const chaveNf = soDigitos(r.chave);
    if (!chaveNf) { ignoradas++; continue; }
    const clienteId = porCnpj.get(soDigitos(r.empresa_cnpj)) ?? porCodigo.get(String(r.empresa_codigo)) ?? unica;
    if (!clienteId) {
      ignoradas++;
      if (naoAtribuidas.length < MAX_NAO_ATRIBUIDAS) {
        naoAtribuidas.push({
          chave: chaveNf, emitente: r.emitente_nome || null, valor: num(r.valor), data_emissao: dataISO(r.data_emissao),
          empresa_codigo: r.empresa_codigo ?? null, empresa_nome: r.empresa_nome || null, empresa_cnpj: r.empresa_cnpj || null,
        });
      }
      continue;
    }
    linhas.push({
      cliente_id: clienteId,
      empresa_codigo: num(r.empresa_codigo),
      chave: chaveNf,
      cnpj_fornecedor: r.emitente_cnpj ? String(r.emitente_cnpj) : null,
      razao_social_fornecedor: r.emitente_nome || null,
      data_emissao: dataISO(r.data_emissao),
      valor: num(r.valor),
      situacao_manifestacao: 0,             // filtro nfe_evento = 0 ("sem manifestação")
      dados_origem: { manifestacao_grid: r.manifestacao_grid ?? null, situacao_nfe: r.situacao_nfe ?? null },
    });
  }

  // Entrada no ERP: nfe.nota_fiscal preenchida ou Confirmação da Operação.
  const verificarErp = async (pendentes: any[]) => {
    const chaves = [...new Set(pendentes.map((n) => soDigitos(n.chave_documento)).filter((c) => c.length === 44))];
    const entradas = new Map<string, { lancada: boolean; ref: string | null }>();
    for (let i = 0; i < chaves.length; i += 300) {
      const rows = await executarQuery(rede, `
        select n.chave_acesso as chave, n.nota_fiscal,
               max(m.nfe_evento) filter (where m.nfe_evento = ${EVENTO_CONFIRMACAO}) as confirmada
          from nfe n
          left join nfe_manifestacao m on m.nfe = n.grid
         where n.chave_acesso = any($1::text[])
         group by n.chave_acesso, n.nota_fiscal
      `, [chaves.slice(i, i + 300)]);
      for (const r of rows as any[]) {
        const k = String(r.chave || '');
        const nf = r.nota_fiscal != null && String(r.nota_fiscal) !== '' ? String(r.nota_fiscal) : null;
        const atual = entradas.get(k);
        entradas.set(k, { lancada: !!nf || r.confirmada != null || !!atual?.lancada, ref: nf ?? atual?.ref ?? null });
      }
    }
    const sim: any[] = [];
    const nao: string[] = [];
    for (const n of pendentes) {
      const e = entradas.get(soDigitos(n.chave_documento));
      if (!e) continue;                     // o Autosystem não conhece: fica sem verificar
      if (e.lancada) sim.push({ id: n.id, ref: e.ref });
      else nao.push(n.id);
    }
    return { sim, nao };
  };

  return { empresas: empresas as any[], linhas, ignoradas, naoAtribuidas, verificarErp };
}

// Notas ainda não verificadas como "no ERP": as do período e as em aberto de até 1 ano.
async function pendentesDeVerificacao(supabase: any, clienteIds: string[], dataDe: string, dataAte: string) {
  const cols = 'id, cliente_id, chave_documento, data_emissao, compra_codigo';
  const todas = async (montar: () => any) => {
    const lista: any[] = [];
    for (let i = 0; i < 30; i++) {
      const { data, error } = await montar().order('id').range(i * 1000, i * 1000 + 999);
      if (error) throw new Error(error.message);
      lista.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return lista;
  };
  const base = () => supabase.from('nf_manifestacao').select(cols).in('cliente_id', clienteIds).not('lancada_erp', 'is', true);
  const doPeriodo = await todas(() => base().gte('data_emissao', dataDe).lte('data_emissao', dataAte));
  const abertasAntigas = await todas(() => base().neq('status_portal', 'lancada').lt('data_emissao', dataDe).gte('data_emissao', hojeBR(-365)));
  const vistas = new Set<string>();
  return [...doPeriodo, ...abertasAntigas].filter((n) => !vistas.has(n.id) && !!vistas.add(n.id));
}

// ─── Handler ────────────────────────────────────────────────────────────────
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Body JSON inválido' }, 400); }
  const chaveApiId: string | null = body?.chave_api_id || null;
  const asRedeId: string | null = body?.as_rede_id || null;
  if (!chaveApiId === !asRedeId) return json({ error: 'Informe chave_api_id OU as_rede_id' }, 400);
  const dataDe: string = ISO.test(body?.data_de || '') ? body.data_de : hojeBR(-90);
  const dataAte: string = ISO.test(body?.data_ate || '') ? body.data_ate : hojeBR();

  try { await autorizar(req, chaveApiId, asRedeId); }
  catch (e) { return json({ error: (e as Error).message }, e instanceof ErroHttp ? e.status : 403); }

  const supaUrl = Deno.env.get('SUPABASE_URL');
  const supaKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supaUrl || !supaKey) return json({ error: 'SUPABASE_URL/SERVICE_ROLE_KEY não configurados' }, 500);
  const supabase = createClient(supaUrl, supaKey, { auth: { persistSession: false } });

  // Linha de situação da rede + trava (uma sincronização por rede por vez).
  const chaveConf = chaveApiId ? 'chave_api_id' : 'as_rede_id';
  const redeId = (chaveApiId || asRedeId) as string;
  const { error: errIns } = await supabase.from('nf_manifestacao_sync_rede')
    .upsert({ [chaveConf]: redeId }, { onConflict: chaveConf, ignoreDuplicates: true });
  if (errIns) return json({ error: 'Falha ao registrar a sincronização', detail: errIns.message }, 500);
  const agora = new Date();
  const { data: travada } = await supabase.from('nf_manifestacao_sync_rede')
    .update({ em_andamento_desde: agora.toISOString() })
    .eq(chaveConf, redeId)
    .or(`em_andamento_desde.is.null,em_andamento_desde.lt.${new Date(agora.getTime() - 10 * 60_000).toISOString()}`)
    .select('id');
  if (!travada?.length) return json({ error: 'Já existe uma sincronização desta rede em andamento. Tente em alguns minutos.' }, 409);

  const inicio = Date.now();
  try {
    const origem = chaveApiId
      ? await origemWebposto(supabase, chaveApiId, dataDe, dataAte)
      : await origemAutosystem(supabase, asRedeId as string);

    let novas = 0, atualizadas = 0;
    await emLotes(origem.linhas, 500, async (lote) => {
      const { data, error } = await supabase.rpc('nf_sync_upsert', { p_rows: lote });
      if (error) throw new Error('Gravar notas: ' + error.message);
      novas += Number(data?.novas || 0);
      atualizadas += Number(data?.atualizadas || 0);
    });

    // Conferência no ERP — falha aqui não derruba a sincronização.
    let lancadasErp = 0, foraDoErp: number | null = null, avisoErp: string | null = null;
    try {
      const pendentes = await pendentesDeVerificacao(supabase, origem.empresas.map((e) => e.id), dataDe, dataAte);
      if (pendentes.length) {
        const { sim, nao } = await origem.verificarErp(pendentes);
        foraDoErp = 0;
        await emLotes(sim, 300, async (lote) => {
          const { data, error } = await supabase.rpc('nf_marcar_erp', { p_lancadas: lote, p_nao: [] });
          if (error) throw new Error(error.message);
          lancadasErp += Number(data?.lancadas_agora || 0);
        });
        await emLotes(nao, 500, async (lote) => {
          const { data, error } = await supabase.rpc('nf_marcar_erp', { p_lancadas: [], p_nao: lote });
          if (error) throw new Error(error.message);
          foraDoErp = (foraDoErp || 0) + Number(data?.fora_do_erp || 0);
        });
      }
    } catch (e) {
      avisoErp = (e as Error).message;
      console.error('[nf-manifestacao-sync] conferência no ERP:', avisoErp);
    }

    // Regra da rede (264): Ciência da Operação automática das notas novas (até 10 dias),
    // se a CCI tiver o certificado da empresa. Falha não derruba a sincronização.
    let ciencias = 0;
    try {
      const { data: rg } = await supabase.from('nf_regras_rede').select('ciencia_automatica').eq(chaveConf, redeId).maybeSingle();
      if (rg?.ciencia_automatica) ciencias = await cienciaAutomatica(supabase, origem.empresas.map((e) => e.id));
    } catch (e) {
      console.error('[nf-manifestacao-sync] ciência automática:', (e as Error).message);
    }

    const ms = Date.now() - inicio;
    const mensagem = `${novas} nova(s), ${atualizadas} atualizada(s)` +
      (lancadasErp ? `, ${lancadasErp} lançada(s) pelo ERP` : '') +
      (ciencias ? `, ${ciencias} Ciência(s) na SEFAZ` : '') +
      (origem.ignoradas ? `, ${origem.ignoradas} sem empresa correspondente` : '') +
      (avisoErp ? ` — conferência no ERP falhou: ${avisoErp}` : '') +
      ` (${Math.round(ms / 1000)}s)`;
    await supabase.from('nf_manifestacao_sync_rede').update({
      em_andamento_desde: null, ultimo_sync_em: new Date().toISOString(), ultimo_ok: true,
      mensagem: mensagem.slice(0, 500), novas, atualizadas, lancadas_erp: lancadasErp, ignoradas: origem.ignoradas,
      nao_atribuidas: origem.naoAtribuidas, atualizado_em: new Date().toISOString(),
    }).eq(chaveConf, redeId);

    return json({ ok: true, novas, atualizadas, lancadas_erp: lancadasErp, fora_do_erp: foraDoErp,
      ignoradas: origem.ignoradas, nao_atribuidas: origem.naoAtribuidas.length, total: origem.linhas.length, ms, mensagem });
  } catch (e) {
    const msg = (e as Error).message || String(e);
    await supabase.from('nf_manifestacao_sync_rede').update({
      em_andamento_desde: null, ultimo_sync_em: new Date().toISOString(), ultimo_ok: false,
      mensagem: msg.slice(0, 500), atualizado_em: new Date().toISOString(),
    }).eq(chaveConf, redeId);
    return json({ error: msg }, e instanceof ErroHttp ? e.status : 502);
  }
});
