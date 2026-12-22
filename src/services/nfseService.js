// NFS-e de serviços (Contas a pagar › aba "Serviços", migration 266).
// Notas trazidas da Distribuição Nacional (ADN) pela Edge nfse-sync com o
// certificado A1 da raiz do CNPJ. Leitura pela RLS (CCI e quem vê a empresa).
import { supabase } from '../lib/supabase';

// Sem o XML na lista (vem à parte, em baixarXml)
const COLS = 'id, cliente_id, chave, nsu, papel, numero, data_emissao, data_competencia, prestador_cnpj, prestador_nome, '
  + 'tomador_doc, tomador_nome, municipio, codigo_servico, descricao_servico, valor_servico, valor_liquido, valor_iss, '
  + 'iss_retido, valor_retencoes, situacao, situacao_em';

// Notas em que a empresa é TOMADORA (serviços contratados), emitidas no período.
export async function listarNotas({ clienteIds = [], de, ate }) {
  if (!clienteIds.length) return [];
  const todas = [];
  const PAGINA = 1000;
  for (let i = 0; ; i += PAGINA) {
    let q = supabase.from('nfse_documento').select(COLS)
      .in('cliente_id', clienteIds).eq('papel', 'tomador')
      .order('data_emissao', { ascending: false }).range(i, i + PAGINA - 1);
    if (de) q = q.gte('data_emissao', `${de}T00:00:00-03:00`);
    if (ate) q = q.lte('data_emissao', `${ate}T23:59:59-03:00`);
    const { data, error } = await q;
    if (error) throw error;
    todas.push(...(data || []));
    if (!data || data.length < PAGINA) break;
  }
  return todas.map(n => ({
    ...n,
    valor_servico: n.valor_servico == null ? null : Number(n.valor_servico),
    valor_liquido: n.valor_liquido == null ? null : Number(n.valor_liquido),
    valor_iss: n.valor_iss == null ? null : Number(n.valor_iss),
    valor_retencoes: n.valor_retencoes == null ? null : Number(n.valor_retencoes),
  }));
}

// Situação da última sincronização de cada empresa
export async function situacaoSync(clienteIds = []) {
  if (!clienteIds.length) return [];
  const { data, error } = await supabase.from('nfse_sync_empresa')
    .select('cliente_id, ultimo_nsu, em_andamento_desde, ultimo_sync_em, ultimo_ok, mensagem, novas')
    .in('cliente_id', clienteIds);
  if (error) throw error;
  return data || [];
}

async function chamar(body) {
  const { data, error } = await supabase.functions.invoke('nfse-sync', { body });
  if (error) {
    let msg = error.message;
    try { if (error.context?.json) { const b = await error.context.json(); msg = b?.error || msg; } } catch { /* sem corpo */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

// Busca na Receita as notas novas da rede → { novas, empresas: [{ nome, ok, novas, mensagem }] }
export function sincronizar({ chaveApiId = null, asRedeId = null }) {
  if (!chaveApiId === !asRedeId) throw new Error('Informe a rede (Webposto ou Autosystem)');
  return chamar({ acao: 'sincronizar', chave_api_id: chaveApiId, as_rede_id: asRedeId });
}

function baixar(blob, nome) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const nomeArquivo = (n, ext) => `NFSe_${n.numero || n.chave}_${String(n.prestador_nome || '').replace(/[^\w]+/g, '_').slice(0, 40)}.${ext}`;

export async function baixarXml(nota) {
  const { data, error } = await supabase.from('nfse_documento').select('xml').eq('id', nota.id).maybeSingle();
  if (error) throw error;
  if (!data?.xml) throw new Error('XML não encontrado.');
  baixar(new Blob([data.xml], { type: 'application/xml' }), nomeArquivo(nota, 'xml'));
}

// PDF (DANFSe) pela NFS-e Nacional, com o certificado da empresa
export async function baixarPdf(nota) {
  const r = await chamar({ acao: 'pdf', id: nota.id });
  const bin = atob(r.pdf_b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  baixar(new Blob([bytes], { type: 'application/pdf' }), nomeArquivo(nota, 'pdf'));
}

// ─── Etiquetas (migration 270) ───────────────────────────────
// Catálogo global (só a CCI edita) + etiquetas aplicadas em cada nota.
const COLS_ETIQUETA = 'id, nome, cor, ordem';

export async function listarEtiquetas() {
  const { data, error } = await supabase.from('nfse_etiqueta').select(COLS_ETIQUETA)
    .order('ordem').order('nome');
  if (error) throw error;
  return data || [];
}

const erroNomeDuplicado = (error) => (error?.code === '23505' ? new Error('Já existe uma etiqueta com esse nome.') : error);

export async function criarEtiqueta({ nome, cor, ordem = 0 }) {
  const { data, error } = await supabase.from('nfse_etiqueta')
    .insert({ nome: String(nome || '').trim(), cor, ordem }).select(COLS_ETIQUETA).single();
  if (error) throw erroNomeDuplicado(error);
  return data;
}

export async function atualizarEtiqueta(id, { nome, cor }) {
  const { data, error } = await supabase.from('nfse_etiqueta')
    .update({ nome: String(nome || '').trim(), cor }).eq('id', id).select(COLS_ETIQUETA).single();
  if (error) throw erroNomeDuplicado(error);
  return data;
}

export async function excluirEtiqueta(id) {
  const { error } = await supabase.from('nfse_etiqueta').delete().eq('id', id);
  if (error) throw error;
}

// Etiquetas aplicadas nas notas informadas → Map(documento_id → Set(etiqueta_id))
export async function listarEtiquetasDasNotas(documentoIds = []) {
  const mapa = new Map();
  const LOTE = 200; // .in() vai na URL
  for (let i = 0; i < documentoIds.length; i += LOTE) {
    const { data, error } = await supabase.from('nfse_documento_etiqueta')
      .select('documento_id, etiqueta_id').in('documento_id', documentoIds.slice(i, i + LOTE));
    if (error) throw error;
    (data || []).forEach(r => {
      if (!mapa.has(r.documento_id)) mapa.set(r.documento_id, new Set());
      mapa.get(r.documento_id).add(r.etiqueta_id);
    });
  }
  return mapa;
}

export async function aplicarEtiqueta(nota, etiquetaId, usuarioNome = '') {
  const { error } = await supabase.from('nfse_documento_etiqueta').insert({
    documento_id: nota.id, etiqueta_id: etiquetaId, cliente_id: nota.cliente_id,
    criado_por_nome: usuarioNome || null,
  });
  if (error && error.code !== '23505') throw error; // já aplicada = ok
}

export async function retirarEtiqueta(nota, etiquetaId) {
  const { error } = await supabase.from('nfse_documento_etiqueta').delete()
    .eq('documento_id', nota.id).eq('etiqueta_id', etiquetaId);
  if (error) throw error;
}
