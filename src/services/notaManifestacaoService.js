// ============================================================
// Service de Notas Fiscais a Manifestar
//
// Camada de dados das tabelas `nf_manifestacao*`, gestão de arquivos no
// bucket Supabase Storage `nfs-manifestacao` e chamada da sincronização no
// servidor (Edge nf-manifestacao-sync). Mudanças de status: só por RPC (261).
//
// O fluxo de vida da nota:
//   pendente  → veio da sincronização com o ERP, ninguém abriu ainda
//   em_preenchimento → cliente abriu e está preenchendo
//   enviada   → cliente concluiu, aguarda CCI
//   lancada   → CCI lançou no ERP (botão) ou a sincronização achou a entrada no ERP
//   devolvida → admin pediu correção; cliente edita e reenvia
// ============================================================

import { supabase } from '../lib/supabase';

const BUCKET = 'nfs-manifestacao';
const TIPOS_ARQUIVO = ['nota_fiscal', 'boleto', 'foto_produto', 'foto_codigo_barras'];
const TIPOS_NIVEL_PRODUTO = new Set(['foto_produto', 'foto_codigo_barras']);

export const STATUS_PORTAL = [
  { key: 'pendente',        label: 'Pendente',         cor: 'gray'    },
  { key: 'em_preenchimento',label: 'Em preenchimento', cor: 'amber'   },
  { key: 'enviada',         label: 'Enviada à CCI',    cor: 'blue'    },
  { key: 'lancada',         label: 'Lançada',          cor: 'emerald' },
  { key: 'devolvida',       label: 'Devolvida',        cor: 'rose'    },
];

export const TIPO_DESTINACAO = [
  { key: 'estoque',     label: 'Estoque (revenda)' },
  { key: 'uso_consumo', label: 'Uso e consumo' },
];

// ─── Listagem / consulta ─────────────────────────────────────

// Lista notas do cliente (com produtos e arquivos contados).
export async function listarPorCliente(clienteId, { status } = {}) {
  if (!clienteId) return [];
  let q = supabase
    .from('nf_manifestacao')
    .select('*, produtos:nf_manifestacao_produto(count), arquivos:nf_manifestacao_arquivo(id, tipo)')
    .eq('cliente_id', clienteId)
    .order('data_emissao', { ascending: false });
  if (status) q = q.eq('status_portal', status);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []).map(enriquecerContagens);
}

// Lista todas as notas enviadas para admin (qualquer cliente).
// Lista para admin com filtros opcionais. `status` aceita string única OU
// array (ex: ['pendente','em_preenchimento'] pra fila de cobrança).
// `chaveApiId` filtra por rede do cliente. `dataDe`/`dataAte` filtram por
// data_emissao da NF (formato YYYY-MM-DD).
export async function listarParaAdmin({ status, chaveApiId, asRedeId, dataDe, dataAte } = {}) {
  let q = supabase
    .from('nf_manifestacao')
    .select(`*,
      cliente:clientes(id, nome, cnpj, chave_api_id, as_rede_id),
      produtos:nf_manifestacao_produto(count),
      arquivos:nf_manifestacao_arquivo(id, tipo)`)
    .order('enviada_em', { ascending: false, nullsFirst: false });

  if (Array.isArray(status))      q = q.in('status_portal', status);
  else if (status)                q = q.eq('status_portal', status);
  else                            q = q.in('status_portal', ['pendente', 'em_preenchimento', 'enviada', 'lancada', 'devolvida']);

  if (dataDe)  q = q.gte('data_emissao', dataDe);
  if (dataAte) q = q.lte('data_emissao', dataAte);

  const { data, error } = await q;
  if (error) throw error;

  let rows = (data || []).map(enriquecerContagens);
  // Filtro de rede aplicado no JS (relação aninhada — Postgrest exige outro padrão).
  // Webposto = chave_api_id; Autosystem = as_rede_id.
  if (chaveApiId) rows = rows.filter(r => r.cliente?.chave_api_id === chaveApiId);
  if (asRedeId)   rows = rows.filter(r => r.cliente?.as_rede_id === asRedeId);
  return rows;
}

function enriquecerContagens(row) {
  const arqs = row.arquivos || [];
  return {
    ...row,
    qtdProdutos: row.produtos?.[0]?.count ?? 0,
    qtdNotaFiscal: arqs.filter(a => a.tipo === 'nota_fiscal').length,
    qtdBoleto:     arqs.filter(a => a.tipo === 'boleto').length,
  };
}

// Detalhe completo: nota + produtos + arquivos.
export async function obter(id) {
  if (!id) return null;
  const { data, error } = await supabase
    .from('nf_manifestacao')
    .select(`*,
      cliente:clientes(id, nome, cnpj),
      produtos:nf_manifestacao_produto(*),
      arquivos:nf_manifestacao_arquivo(*)`)
    .eq('id', id)
    .maybeSingle(); // nota apagada / sem acesso → null (não "cannot coerce…")
  if (error) throw error;
  if (data?.produtos) data.produtos.sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  return data;
}

// ─── Sincronização (no servidor) ─────────────────────────────

// Sincroniza UMA rede no servidor (Edge nf-manifestacao-sync, migration 261):
// busca as notas a manifestar no ERP (Webposto: Quality; Autosystem: banco do
// cliente), cria as novas, atualiza as existentes e lança sozinha as que já têm
// entrada no ERP. Também roda de hora em hora pelo pg_cron nas redes com a
// sincronização automática ligada. Passe chaveApiId (Webposto) OU asRedeId.
export async function sincronizar({ chaveApiId = null, asRedeId = null, dataDe = null, dataAte = null } = {}) {
  if (!chaveApiId === !asRedeId) throw new Error('Informe a rede (Webposto ou Autosystem)');
  const { data, error } = await supabase.functions.invoke('nf-manifestacao-sync', {
    body: { chave_api_id: chaveApiId, as_rede_id: asRedeId, data_de: dataDe, data_ate: dataAte },
  });
  if (error) throw await erroDaFuncao(error);
  if (data?.error) throw new Error(data.error);
  return data; // { novas, atualizadas, lancadas_erp, ignoradas, nao_atribuidas, mensagem, ... }
}

async function erroDaFuncao(error) {
  try {
    if (error.context && typeof error.context.json === 'function') {
      const body = await error.context.json();
      return new Error(body?.error || body?.detail || error.message);
    }
  } catch { /* mantém a mensagem original */ }
  return new Error(error.message || 'Falha ao sincronizar');
}

// Situação da sincronização da rede (última execução, automática, notas sem empresa).
export async function obterSituacaoSync({ chaveApiId = null, asRedeId = null } = {}) {
  if (!chaveApiId && !asRedeId) return null;
  let q = supabase.from('nf_manifestacao_sync_rede').select('*');
  q = chaveApiId ? q.eq('chave_api_id', chaveApiId) : q.eq('as_rede_id', asRedeId);
  const { data, error } = await q.maybeSingle();
  if (error) throw error;
  return data;
}

// Liga/desliga a sincronização automática (de hora em hora) da rede. Só CCI.
export async function definirSyncAutomatico({ chaveApiId = null, asRedeId = null, ligado }) {
  const { error } = await supabase.rpc('nf_sync_definir_automatico', {
    p_chave_api_id: chaveApiId, p_as_rede_id: asRedeId, p_ligado: !!ligado,
  });
  if (error) throw error;
}

// Histórico da nota (sincronizada, enviada, devolvida, lançada…), mais antigo primeiro.
export async function listarEventos(nfId) {
  if (!nfId) return [];
  const { data, error } = await supabase
    .from('nf_manifestacao_evento')
    .select('id, tipo, usuario_nome, detalhe, criado_em')
    .eq('nf_manifestacao_id', nfId)
    .order('criado_em', { ascending: true });
  if (error) throw error;
  return data || [];
}

// ─── Edição da nota e produtos ───────────────────────────────

export async function atualizar(id, campos) {
  const payload = { ...campos };
  delete payload.id;
  delete payload.cliente_id;
  delete payload.chave_documento;
  delete payload.created_at;
  delete payload.updated_at;
  const { data, error } = await supabase
    .from('nf_manifestacao')
    .update(payload)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function adicionarProduto(nfId, produto) {
  const payload = {
    nf_manifestacao_id: nfId,
    codigo_barras: produto.codigo_barras || null,
    codigo_interno: produto.codigo_interno || null,
    descricao: produto.descricao || null,
    quantidade: Number(produto.quantidade) || 1,
    valor_unitario: Number(produto.valor_unitario) || 0,
    // conversão de embalagem (migração 217): 2 caixas × 24 un → quantidade 48
    embalagem_qtd: produto.embalagem_qtd ?? null,
    embalagem_tipo: produto.embalagem_tipo ?? null,
    unidades_por_embalagem: produto.unidades_por_embalagem ?? null,
    ordem: produto.ordem ?? 0,
    produto_novo: !!produto.produto_novo,
    tipo_destinacao: produto.tipo_destinacao || 'estoque',
    bonificacao: !!produto.bonificacao,
  };
  const { data, error } = await supabase
    .from('nf_manifestacao_produto')
    .insert(payload)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// Cria um produto NOVO (não cadastrado no Webposto) com 2 fotos obrigatórias:
// o produto em si + o código de barras. A CCI usa pra cadastrar no Webposto
// antes do lançamento. Faz tudo numa transação lógica: se qualquer upload
// falhar, remove o produto pra não deixar estado inconsistente.
export async function adicionarProdutoNovo({
  nfId, clienteId, descricao, codigoBarras, quantidade, valorUnitario, ordem,
  fotoProduto, fotoCodigoBarras, qtdColunas = {},
}) {
  if (!nfId || !clienteId) throw new Error('nfId e clienteId obrigatórios');
  if (!descricao || !descricao.trim()) throw new Error('Descrição do produto é obrigatória');
  if (!fotoProduto)       throw new Error('Anexe uma foto do produto');
  if (!fotoCodigoBarras)  throw new Error('Anexe uma foto do código de barras');

  // 1) Cria o produto. Mensagem amigável se a migration 063 ainda não foi aplicada.
  let produto;
  try {
    produto = await adicionarProduto(nfId, {
      codigo_barras: codigoBarras || null,
      codigo_interno: null,                       // CCI define ao cadastrar
      descricao: descricao.trim(),
      quantidade, valor_unitario: valorUnitario,
      ...qtdColunas, // quantidade + embalagem (sobrescreve quantidade quando vem)
      ordem,
      produto_novo: true,
    });
  } catch (err) {
    if (/produto_novo|column.*does not exist/i.test(err.message || '')) {
      throw new Error('Banco desatualizado: migration 063 não foi aplicada. Rode `supabase db push`.');
    }
    throw err;
  }

  // 2) Sobe as duas fotos. Rollback do produto se algo falhar.
  try {
    await adicionarArquivo({ nfId, clienteId, tipo: 'foto_produto',        file: fotoProduto,       produtoId: produto.id });
    await adicionarArquivo({ nfId, clienteId, tipo: 'foto_codigo_barras', file: fotoCodigoBarras,  produtoId: produto.id });
  } catch (err) {
    await excluirProduto(produto.id).catch(() => {});
    if (/produto_id|column.*does not exist/i.test(err.message || '')) {
      throw new Error('Banco desatualizado: migration 063 não foi aplicada. Rode `supabase db push`.');
    }
    if (/check constraint/i.test(err.message || '')) {
      throw new Error('Erro de validação no banco. Verifique se a migration 063 foi aplicada completamente. Detalhe: ' + err.message);
    }
    throw err;
  }
  return produto;
}

export async function atualizarProduto(id, campos) {
  const payload = { ...campos };
  delete payload.id;
  delete payload.nf_manifestacao_id;
  delete payload.subtotal;       // calculado pelo banco
  delete payload.created_at;
  const { data, error } = await supabase
    .from('nf_manifestacao_produto')
    .update(payload)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function excluirProduto(id) {
  const { error } = await supabase
    .from('nf_manifestacao_produto').delete().eq('id', id);
  if (error) throw error;
}

// ─── Arquivos (upload / download / delete) ────────────────────

// Faz upload de arquivo no bucket privado e registra na tabela.
// `produtoId` é obrigatório para tipos foto_produto/foto_codigo_barras e
// inválido para nota_fiscal/boleto.
export async function adicionarArquivo({ nfId, clienteId, tipo, file, produtoId = null }) {
  if (!TIPOS_ARQUIVO.includes(tipo)) throw new Error(`Tipo inválido: ${tipo}`);
  if (!file) throw new Error('Arquivo obrigatório');
  if (TIPOS_NIVEL_PRODUTO.has(tipo) && !produtoId) {
    throw new Error('produtoId é obrigatório para fotos de produto');
  }
  if (!TIPOS_NIVEL_PRODUTO.has(tipo) && produtoId) {
    throw new Error('produtoId não deve ser informado para nota_fiscal/boleto');
  }

  const ts = Date.now();
  const seguro = sanitizarNomeArquivo(file.name);
  const subpasta = produtoId ? `${tipo}/${produtoId}` : tipo;
  const path = `${clienteId}/${nfId}/${subpasta}/${ts}-${seguro}`;

  const { error: errUp } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (errUp) throw errUp;

  const { data, error } = await supabase
    .from('nf_manifestacao_arquivo')
    .insert({
      nf_manifestacao_id: nfId,
      produto_id: produtoId,
      tipo,
      storage_path: path,
      nome_original: file.name,
      tamanho_bytes: file.size,
      mime_type: file.type || null,
    })
    .select()
    .single();
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]).catch(() => {});
    throw error;
  }
  return data;
}

// Gera URL assinada temporária (60min) pra visualizar/baixar.
export async function urlAssinada(storagePath, expiresSec = 3600) {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, expiresSec);
  if (error) throw error;
  return data?.signedUrl || null;
}

export async function excluirArquivo(arquivo) {
  if (!arquivo?.id || !arquivo?.storage_path) return;
  // Remove primeiro do storage; se falhar, mantém a linha pra retentativa.
  const { error: errSt } = await supabase.storage
    .from(BUCKET).remove([arquivo.storage_path]);
  if (errSt && errSt.message && !/not found/i.test(errSt.message)) throw errSt;
  const { error } = await supabase
    .from('nf_manifestacao_arquivo').delete().eq('id', arquivo.id);
  if (error) throw error;
}

function sanitizarNomeArquivo(nome) {
  return String(nome).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}

// ─── Transições de status ────────────────────────────────────
// Todas pelo banco (RPCs SECURITY DEFINER da migration 261): validam quem pode,
// a situação atual e gravam o histórico. UPDATE direto de status é bloqueado.

async function rpcNota(nome, args) {
  const { data, error } = await supabase.rpc(nome, args);
  if (error) throw new Error(error.message);
  return data;
}

// Cliente envia para a CCI. O banco exige: ao menos 1 produto, todos com
// destinação, ao menos 1 arquivo de Nota Fiscal e boleto OU motivo sem boleto.
export function enviarParaCci(id) {
  return rpcNota('nf_enviar', { p_id: id });
}

// Cliente desfaz o envio enquanto a CCI não lançou (ex.: anexou a foto errada).
export function trazerDeVolta(id, motivo = null) {
  return rpcNota('nf_trazer_de_volta', { p_id: id, p_motivo: motivo || null });
}

// CCI marca como lançada. `lancamentoRef` = nº da entrada no ERP (opcional).
export function marcarLancada(id, { lancamentoRef = null } = {}) {
  return rpcNota('nf_lancar', { p_id: id, p_lancamento_ref: lancamentoRef || null });
}

// CCI devolve para correção — motivos POR ITEM e/ou na Nota Fiscal / Boletos.
// `motivos`: [{ produtoId, motivo }]. Exige ao menos um motivo.
export function devolverParaCliente(id, { motivos, motivoNf, motivoBoleto }) {
  const lista = (motivos || [])
    .map(m => ({ produto_id: m.produtoId, motivo: (m.motivo || '').trim() }))
    .filter(m => m.produto_id && m.motivo);
  return rpcNota('nf_devolver', {
    p_id: id,
    p_motivos: lista,
    p_motivo_nf: (motivoNf || '').trim() || null,
    p_motivo_boleto: (motivoBoleto || '').trim() || null,
  });
}

// CCI desfaz um lançamento (lançada pelo ERP volta para o status de antes).
export function reabrir(id) {
  return rpcNota('nf_reabrir', { p_id: id });
}
