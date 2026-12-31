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
import { lerNfeXml, textoDosBytes } from '../utils/nfeXml';
import { intervaloPeriodo } from '../utils/nfCertificadoUso';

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

// Fila da CCI (todas as redes ou uma). As notas EM ABERTO (pendente, em
// preenchimento, enviada, devolvida) vêm sempre, de qualquer data — a fila não pode
// esconder nota antiga; o período (data de emissão) vale só para as lançadas.
// Rede: chaveApiId (Webposto) OU asRedeId (Autosystem); sem nenhum = todas.
// Paginado (o PostgREST devolve no máx. 1000 linhas por consulta).
const STATUS_ABERTOS = ['pendente', 'em_preenchimento', 'enviada', 'devolvida'];
export async function listarParaAdmin({ chaveApiId = null, asRedeId = null, dataDe = null, dataAte = null } = {}) {
  const montar = () => {
    let q = supabase
      .from('nf_manifestacao')
      .select(`*,
        cliente:clientes!inner(id, nome, cnpj, estado, chave_api_id, as_rede_id),
        sefaz:nf_sefaz_nota(confirmacao_em),
        produtos:nf_manifestacao_produto(count),
        arquivos:nf_manifestacao_arquivo(id, tipo)`);
    if (chaveApiId) q = q.eq('cliente.chave_api_id', chaveApiId);
    if (asRedeId)   q = q.eq('cliente.as_rede_id', asRedeId);
    if (dataDe && dataAte) {
      q = q.or(`status_portal.in.(${STATUS_ABERTOS.join(',')}),and(data_emissao.gte.${dataDe},data_emissao.lte.${dataAte})`);
    }
    return q.order('id');
  };
  const rows = [];
  for (let pagina = 0; pagina < 50; pagina++) {
    const { data, error } = await montar().range(pagina * 1000, pagina * 1000 + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows.map(enriquecerContagens);
}

// Acha a nota pela chave de 44 dígitos (leitura do código de barras do DANFE).
// A RLS limita ao que o usuário vê. Devolve { id, status_portal } ou null.
export async function buscarPorChave(chave) {
  const c = String(chave || '').replace(/\D/g, '');
  if (c.length !== 44) return null;
  const { data, error } = await supabase
    .from('nf_manifestacao')
    .select('id, status_portal, cliente_id')
    .eq('chave_documento', c)
    .limit(1);
  if (error) throw error;
  return data?.[0] || null;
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
      cliente:clientes(id, nome, cnpj, chave_api_id, as_rede_id),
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

// Situação da sincronização de TODAS as redes (fila consolidada da CCI).
export async function listarSituacaoSync() {
  const { data, error } = await supabase.from('nf_manifestacao_sync_rede').select('*');
  if (error) throw error;
  return data || [];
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
    // 262: validade (opcional) e observação do item
    validade: produto.validade || null,
    observacao: (produto.observacao || '').trim() || null,
    // 278: combustível — litros por tanque (a quantidade é a soma)
    ...(produto.tanques?.length ? { tanques: produto.tanques } : {}),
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
  fotoProduto, fotoCodigoBarras, qtdColunas = {}, observacao = null, validade = null,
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
      observacao, validade,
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

// ─── Regras da rede (migration 262) ──────────────────────────

const REGRAS_PADRAO = { travar_itens_incompletos: false, exigir_produto_erp: false, conferencia_xml: false, ciencia_automatica: false };

// Regras de uma rede (sem linha = tudo desligado).
export async function obterRegras({ chaveApiId = null, asRedeId = null } = {}) {
  if (!chaveApiId && !asRedeId) return { ...REGRAS_PADRAO };
  let q = supabase.from('nf_regras_rede').select('*');
  q = chaveApiId ? q.eq('chave_api_id', chaveApiId) : q.eq('as_rede_id', asRedeId);
  const { data, error } = await q.maybeSingle();
  if (error) throw error;
  return data || { ...REGRAS_PADRAO };
}

// Só CCI (admin com notas_fiscais). Cada mudança vai para a auditoria.
export async function salvarRegras({ chaveApiId = null, asRedeId = null, travarItensIncompletos, exigirProdutoErp, conferenciaXml, cienciaAutomatica }) {
  const { error } = await supabase.rpc('nf_regras_salvar', {
    p_chave_api_id: chaveApiId, p_as_rede_id: asRedeId,
    p_travar_itens: !!travarItensIncompletos, p_exigir_produto_erp: !!exigirProdutoErp,
    p_conferencia_xml: conferenciaXml == null ? null : !!conferenciaXml,
    p_ciencia_automatica: cienciaAutomatica == null ? null : !!cienciaAutomatica,
  });
  if (error) throw new Error(error.message);
}

// ─── Prazo de manifestação e fornecedores de combustível (migration 269) ─────

// Prazo das notas ainda com o cliente: Map nf_id → { prazo, prazo_dias, combustivel }.
// 90 dias, ou 20/35 para fornecedor de combustível da rede (Anexo II).
export async function prazosManifestacao(clienteIds) {
  const ids = [...new Set((clienteIds || []).filter(Boolean))];
  const mapa = new Map();
  if (!ids.length) return mapa;
  const { data, error } = await supabase.rpc('nf_prazos_manifestacao', { p_cliente_ids: ids });
  if (error) throw error;
  for (const r of data || []) mapa.set(r.nf_id, { prazo: r.prazo, prazo_dias: r.prazo_dias, combustivel: !!r.combustivel });
  return mapa;
}

// Prazo legal, em dias, de uma nota (90, ou 20/35 para combustível), pela regra do banco.
export async function prazoDiasDaNota(nota) {
  const { data, error } = await supabase.rpc('nf_prazo_manifestacao_dias', {
    p_cliente_id: nota.cliente_id, p_cnpj_fornecedor: nota.cnpj_fornecedor, p_chave: nota.chave_documento,
  });
  if (error) throw error;
  return data ?? null;
}

// Distribuidoras marcadas em todas as redes que o admin vê (prazo das notas na fila da CCI).
export async function listarCombustivelTodasRedes() {
  const { data, error } = await supabase.from('nf_fornecedor_combustivel').select('chave_api_id, as_rede_id, cnpj_raiz').order('id');
  if (error) throw error;
  return data || [];
}

// Distribuidoras de combustível marcadas na rede (raiz de CNPJ).
export async function listarFornecedoresCombustivel({ chaveApiId = null, asRedeId = null }) {
  let q = supabase.from('nf_fornecedor_combustivel').select('cnpj_raiz, nome, criado_em, criado_por_nome').order('nome');
  q = chaveApiId ? q.eq('chave_api_id', chaveApiId) : q.eq('as_rede_id', asRedeId);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

// Inclui ou remove (incluir=false) uma distribuidora da rede. Só CCI; vai para a auditoria.
export async function salvarFornecedorCombustivel({ chaveApiId = null, asRedeId = null, cnpj, nome, incluir }) {
  const { error } = await supabase.rpc('nf_combustivel_fornecedor_salvar', {
    p_chave_api_id: chaveApiId, p_as_rede_id: asRedeId, p_cnpj: cnpj, p_nome: nome || null, p_incluir: !!incluir,
  });
  if (error) throw new Error(error.message);
}

// Fornecedores das notas da rede no último ano (para marcar as distribuidoras),
// agrupados por raiz de CNPJ, do que mais emitiu para o que menos.
export async function listarFornecedoresDaRede({ chaveApiId = null, asRedeId = null }) {
  const desde = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const porRaiz = new Map();
  for (let inicio = 0; ; inicio += 1000) {
    let q = supabase.from('nf_manifestacao')
      .select('cnpj_fornecedor, razao_social_fornecedor, cliente:clientes!inner(chave_api_id, as_rede_id)')
      .gte('data_emissao', desde)
      .order('id')
      .range(inicio, inicio + 999);
    q = chaveApiId ? q.eq('cliente.chave_api_id', chaveApiId) : q.eq('cliente.as_rede_id', asRedeId);
    const { data, error } = await q;
    if (error) throw error;
    for (const n of data || []) {
      const cnpj = String(n.cnpj_fornecedor || '').replace(/\D/g, '');
      if (cnpj.length < 8) continue;
      const raiz = cnpj.slice(0, 8);
      const atual = porRaiz.get(raiz) || { cnpj_raiz: raiz, cnpj, nome: n.razao_social_fornecedor || '', notas: 0 };
      atual.notas++;
      if (!atual.nome && n.razao_social_fornecedor) atual.nome = n.razao_social_fornecedor;
      porRaiz.set(raiz, atual);
    }
    if (!data || data.length < 1000) break;
  }
  return [...porRaiz.values()].sort((a, b) => b.notas - a.notas);
}

// ─── Embalagem lembrada pela rede (migration 262) ────────────

// Última embalagem usada para o código de barras na rede do usuário.
export async function buscarEmbalagemLembrada(codigoBarras) {
  const cod = String(codigoBarras || '').replace(/\D/g, '');
  if (!cod) return null;
  const { data, error } = await supabase
    .from('nf_produto_embalagem')
    .select('embalagem_tipo, unidades')
    .eq('codigo_barras', cod)
    .limit(1);
  if (error) return null;           // só um atalho: falha não atrapalha a conferência
  return data?.[0] || null;
}

// Guarda "este código vem em caixa com N" para a rede (best-effort).
export async function lembrarEmbalagem({ clienteId, codigoBarras, embalagemTipo, unidades }) {
  if (!clienteId || !codigoBarras || !(Number(unidades) >= 2)) return;
  await supabase.rpc('nf_embalagem_lembrar', {
    p_cliente_id: clienteId, p_codigo: String(codigoBarras),
    p_tipo: embalagemTipo || 'caixa', p_unidades: Math.round(Number(unidades)),
  }).then(() => {}, () => {});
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

// CCI começa (ou assume) o lançamento: fica registrado quem está lançando.
// Devolve { iniciado_por, nome, de_outro?, ja_era? } — de_outro = outra pessoa já
// começou (chame de novo com assumir=true para assumir).
export function iniciarLancamento(id, { assumir = false } = {}) {
  return rpcNota('nf_iniciar_lancamento', { p_id: id, p_assumir: !!assumir });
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

// ─── XML da nota (migration 263, Edge nf-xml) ────────────────

// Itens do XML já importados (ordem da nota).
export async function listarItensXml(nfId) {
  if (!nfId) return [];
  const { data, error } = await supabase
    .from('nf_manifestacao_xml_item')
    .select('*')
    .eq('nf_manifestacao_id', nfId)
    .order('n_item');
  if (error) throw error;
  return data || [];
}

async function chamarNfXml(acao, nfId) {
  const { data, error } = await supabase.functions.invoke('nf-xml', { body: { acao, nf_id: nfId } });
  if (error) throw await erroDaFuncao(error);
  if (data?.error) throw new Error(data.error);
  return data;
}

// Lê o texto do XML, confere a chave e grava os itens. `origem`: erp | anexo | arquivo.
// No Autosystem também busca os vínculos do ERP (produto_fornec) — falha não atrapalha.
export async function importarXml(nota, texto, origem) {
  const xml = lerNfeXml(texto);
  const chaveNota = String(nota.chave_documento || '').replace(/\D/g, '');
  if (xml.chave && chaveNota && xml.chave !== chaveNota) {
    throw new Error('Este XML é de outra nota: a chave de acesso não confere.');
  }
  const { data, error } = await supabase.rpc('nf_xml_importar', {
    p_nf: nota.id, p_chave: xml.chave || chaveNota, p_itens: xml.itens, p_origem: origem,
  });
  if (error) throw new Error(error.message);
  const sug = await chamarNfXml('vinculos_erp', nota.id).catch(() => null);
  return { itens: data?.itens || xml.itens.length, ligados: (data?.ligados || 0) + (sug?.ligados || 0) };
}

// XML do ERP (Autosystem: tabela nfe_xml) ou, se não houver, da SEFAZ com o certificado
// A1 da empresa (fase 4). Erro com a explicação quando ainda não há.
export async function importarXmlDoErp(nota) {
  const r = await chamarNfXml('xml_erp', nota.id);
  if (!r?.xml) throw new Error(r?.motivo || 'O XML desta nota ainda não está disponível.');
  return importarXml(nota, r.xml, r.origem === 'sefaz' ? 'sefaz' : 'erp');
}

// XML que o cliente anexou como "Nota Fiscal".
export async function importarXmlDoAnexo(nota, arquivo) {
  const { data, error } = await supabase.storage.from(BUCKET).download(arquivo.storage_path);
  if (error) throw error;
  return importarXml(nota, textoDosBytes(new Uint8Array(await data.arrayBuffer())), 'anexo');
}

// Arquivo .xml escolhido na hora (não fica guardado).
export async function importarXmlArquivo(nota, file) {
  return importarXml(nota, textoDosBytes(new Uint8Array(await file.arrayBuffer())), 'arquivo');
}

// CCI: liga (ou desliga, produtoId null) um item do XML a um conferido e grava o
// vínculo da rede (fornecedor + cProd → código do ERP + fator).
export async function vincularItemXml(xmlItemId, produtoId, fator = 1) {
  const { error } = await supabase.rpc('nf_xml_vincular', { p_xml_item: xmlItemId, p_produto: produtoId, p_fator: fator });
  if (error) throw new Error(error.message);
}

// Cliente: liga o produto conferido ao item da nota (sem gravar vínculo). `fator` =
// unidades em 1 unidade da nota (277). O banco calcula o valor unitário do produto.
export async function ligarItemXml(xmlItemId, produtoId, fator = null) {
  const { error } = await supabase.rpc('nf_xml_ligar_item', {
    p_xml_item: xmlItemId, p_produto: produtoId, ...(fator ? { p_fator: fator } : {}),
  });
  if (error) throw new Error(error.message);
}

// ─── Envio com certificado A1 (migration 277, D42) ───────────

// A empresa da nota tem certificado válido? (só sim/não; os dados são da CCI)
export async function temCertificado(nfId) {
  const { data, error } = await supabase.rpc('nf_certificado_da_nota', { p_nf: nfId });
  if (error) throw error;
  return !!data;
}

// Vínculos da rede para o fornecedor: Map cProd → { codigo_erp, fator }.
export async function vinculosDoFornecedor(cnpj) {
  const c = String(cnpj || '').replace(/\D/g, '');
  if (!c) return new Map();
  const { data, error } = await supabase.from('nf_produto_vinculo')
    .select('codigo_fornecedor, codigo_erp, fator').eq('cnpj_fornecedor', c);
  if (error) throw error;
  return new Map((data || []).map(v => [v.codigo_fornecedor, v]));
}

export async function marcarNaoVeio(xmlItemId, naoVeio) {
  const { error } = await supabase.rpc('nf_xml_nao_veio', { p_xml_item: xmlItemId, p_nao_veio: !!naoVeio });
  if (error) throw new Error(error.message);
}

// Tenta ligar de novo, sozinho, o que está sem ligação.
export async function religarXml(nfId) {
  const { data, error } = await supabase.rpc('nf_xml_religar', { p_nf: nfId });
  if (error) throw new Error(error.message);
  return data || 0;
}

// Autosystem: sugestões de produto/fator do ERP para os itens do XML.
export function sugerirDoErp(nfId) {
  return chamarNfXml('vinculos_erp', nfId);
}

// Webposto (só CCI): última compra de cada produto conferido, por "Ref." (codigo_interno).
export async function ultimasCompras(nfId) {
  const r = await chamarNfXml('ultimas_compras', nfId);
  return r?.compras || {};
}

// ─── SEFAZ com certificado A1 (migration 264, Edge nf-sefaz) ─

async function chamarNfSefaz(body) {
  const { data, error } = await supabase.functions.invoke('nf-sefaz', { body });
  if (error) throw await erroDaFuncao(error);
  if (data?.error) throw new Error(data.error);
  return data;
}

// A ligação com a SEFAZ (ponte na Vercel) está configurada? Só CCI.
export async function statusSefaz() {
  return chamarNfSefaz({ acao: 'status' });
}

// Certificados cadastrados (só metadados: raiz, CNPJ, titular, validade, UF). Só CCI.
export async function listarCertificados() {
  const { data, error } = await supabase
    .from('nf_certificado')
    .select('raiz, cnpj, titular, validade, uf, atualizado_em, atualizado_por_nome')
    .order('raiz');
  if (error) throw error;
  return data || [];
}

// Envia o .pfx/.p12 e a senha (admin N2 ou N3). O arquivo vai para o Vault no servidor.
export async function salvarCertificado({ file, senha, uf }) {
  if (!file) throw new Error('Escolha o arquivo do certificado (.pfx ou .p12)');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return chamarNfSefaz({ acao: 'certificado_salvar', arquivo_b64: btoa(bin), senha: senha || '', uf });
}

export function excluirCertificado(raiz) {
  return chamarNfSefaz({ acao: 'certificado_excluir', raiz });
}

// Registro de uso do certificado (migration 267, só admin). Período em datas
// de Brasília, fim inclusivo; raiz (uma), raizes (as de uma rede) e finalidade opcionais. Lê em páginas de 1000.
// Devolve { registros, nomes } — nomes: Map cliente_id → nome da empresa.
export async function listarUsoCertificado({ raiz = '', raizes = null, finalidade = '', de, ate }) {
  const { desde, ateExclusivo } = intervaloPeriodo(de, ate);
  const registros = [];
  for (let inicio = 0; ; inicio += 1000) {
    let q = supabase
      .from('nf_certificado_uso')
      .select('id, criado_em, raiz, cnpj, cliente_id, finalidade, resultado, automatico, usuario_nome, usuario_tipo, nf_manifestacao_id, nfse_documento_id, chave, detalhe')
      .gte('criado_em', desde)
      .lt('criado_em', ateExclusivo)
      .order('criado_em', { ascending: false })
      .order('id', { ascending: false })
      .range(inicio, inicio + 999);
    if (raiz) q = q.eq('raiz', raiz);
    else if (raizes) q = q.in('raiz', raizes);
    if (finalidade) q = q.eq('finalidade', finalidade);
    const { data, error } = await q;
    if (error) throw error;
    registros.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const ids = [...new Set(registros.map(r => r.cliente_id).filter(Boolean))];
  const nomes = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from('clientes').select('id, nome').in('id', ids.slice(i, i + 200));
    if (error) throw error;
    for (const c of data || []) nomes.set(c.id, c.nome);
  }
  return { registros, nomes };
}

// O que o portal já fez na SEFAZ para a nota (Ciência, Confirmação, consulta).
export async function obterSefazNota(nfId) {
  const { data, error } = await supabase.from('nf_sefaz_nota').select('*').eq('nf_manifestacao_id', nfId).maybeSingle();
  if (error) throw error;
  return data;
}

// Ciência da Operação (210210) — CCI, ou o cliente enquanto a nota está com ele. Devolve { feita, prazo_vencido?, protocolo }.
export function darCiencia(nfId) {
  return chamarNfSefaz({ acao: 'ciencia', nf_id: nfId });
}

// Confirmação da Operação (210200) — "a mercadoria chegou"; até 180 dias da emissão.
export function darConfirmacao(nfId) {
  return chamarNfSefaz({ acao: 'confirmacao', nf_id: nfId });
}
