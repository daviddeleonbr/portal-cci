// Stone Conciliação (parceiro conciliador) — SÓ admin N3.
// Toda chamada à Stone passa pela Edge Function `stone-conciliacao` (client_secret,
// senhas dos consentimentos e tokens ficam no servidor). Os arquivos baixados
// ficam nas tabelas stone_*, lidas direto via RLS (cci_is_admin_n3).

import { supabase } from '../lib/supabase';

async function chamar(acao, params = {}) {
  const { data, error } = await supabase.functions.invoke('stone-conciliacao', { body: { acao, ...params } });
  if (error) {
    let msg = error.message || 'Falha na integração com a Stone';
    try {
      if (error.context && typeof error.context.json === 'function') {
        const body = await error.context.json();
        if (body?.error) msg = body.error;
      }
    } catch { /* mantém a mensagem genérica */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

// ─── Configuração da parceria ──────────────────────────────────────
// { config: { client_id, layout, tem_client_secret, tem_webhook_token, ultimo_teste_* }, webhook_url }
export function buscarStatus() {
  return chamar('status');
}

// client_secret vazio = mantém o salvo. gerar_webhook_token = troca a URL do webhook
// (consentimentos já pedidos continuam chegando na URL antiga até a Stone atualizar o cache).
export function salvarConfiguracao({ client_id, client_secret, layout, gerar_webhook_token }) {
  return chamar('salvar_config', { client_id, client_secret, layout, gerar_webhook_token });
}

// ─── Estabelecimentos / consentimentos ─────────────────────────────
const COLS_ESTAB = 'id, cliente_id, nome, documento, affiliation_code, stone_codes, payment_profile_id, poi_types, consent_id, status, username, tem_senha, solicitado_em, aceito_em, ativado_em, desativado_em, ultimo_evento_em, erro, ultimo_download_em, created_at';

export async function listarEstabelecimentos() {
  const { data, error } = await supabase.from('stone_estabelecimentos').select(COLS_ESTAB).order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function listarEstabelecimentosDoCliente(clienteId) {
  if (!clienteId) return [];
  const { data, error } = await supabase.from('stone_estabelecimentos').select(COLS_ESTAB).eq('cliente_id', clienteId);
  if (error) throw error;
  return data || [];
}

// Envia o pedido; a Stone manda e-mail ao lojista (e-mail principal do StoneCode).
// `estabelecimento_id` = reenviar para um já cadastrado.
export function solicitarConsentimento({ documento, affiliation_code, cliente_id, nome, estabelecimento_id }) {
  return chamar('solicitar_consentimento', { documento, affiliation_code, cliente_id, nome, estabelecimento_id });
}

export function atualizarEstabelecimento(id, { cliente_id, nome, stone_codes, payment_profile_id, poi_types }) {
  return chamar('atualizar_estabelecimento', { id, cliente_id, nome, stone_codes, payment_profile_id, poi_types });
}

export function excluirEstabelecimento(id) {
  return chamar('excluir_estabelecimento', { id });
}

export function testarConexao(estabelecimentoId) {
  return chamar('testar', { estabelecimento_id: estabelecimentoId });
}

// ─── Download dos arquivos ──────────────────────────────────────────
// A função para antes do limite de tempo e devolve `pendente` — repete até acabar.
// onProgresso({ baixados, pulados, transacoes, erros }) a cada rodada.
export async function baixarPeriodo(estabelecimentoId, { dataInicial, dataFinal, forcar = false }, onProgresso) {
  const acc = { baixados: 0, pulados: 0, transacoes: 0, erros: [], aviso: null, interrompido: null };
  for (let rodada = 0; rodada < 20; rodada++) {
    const r = await chamar('baixar', { estabelecimento_id: estabelecimentoId, dataInicial, dataFinal, forcar });
    acc.baixados += r.baixados || 0;
    acc.transacoes += r.transacoes || 0;
    acc.erros.push(...(r.erros || []));
    acc.pulados = r.pulados || 0; // a cada rodada, os já baixados contam como pulados
    acc.aviso = r.aviso || null;
    acc.interrompido = r.interrompido || null;
    acc.ultimoDisponivel = r.ultimoDisponivel;
    onProgresso?.({ ...acc });
    if (!r.pendente) break;
    forcar = false; // na próxima rodada pula o que acabou de baixar
  }
  return acc;
}

// Importa um arquivo XML/JSON baixado do portal da Stone (mesmo layout da API).
export async function importarArquivo(file, estabelecimentoId) {
  const conteudo = await file.text();
  return chamar('importar_arquivo', { conteudo, estabelecimento_id: estabelecimentoId || undefined });
}

export async function listarArquivos({ estabelecimentoId, dataInicial, dataFinal }) {
  let q = supabase.from('stone_arquivos')
    .select('id, estabelecimento_id, identificador, data_referencia, layout, origem, status, http_status, erro, qtd_transacoes, qtd_capturas, qtd_cancelamentos, total_capturado, total_liquido_previsto, total_pago, baixado_em')
    .order('data_referencia', { ascending: false });
  if (estabelecimentoId) q = q.eq('estabelecimento_id', estabelecimentoId);
  if (dataInicial) q = q.gte('data_referencia', dataInicial);
  if (dataFinal) q = q.lte('data_referencia', dataFinal);
  const { data, error } = await q.limit(2000);
  if (error) throw error;
  return data || [];
}

// ─── Conteúdo ───────────────────────────────────────────────────────
const COLS_TX = 'id, estabelecimento_id, identificador, data_referencia, acquirer_transaction_key, initiator_transaction_key, autorizacao, data_captura, capturada, cancelada, bandeira, modalidade, parcelamento, parcelas, valor_capturado, valor_cancelado, valor_liquido, valor_taxa, cartao, poi_type, cancelamentos, parcelas_det';

// Paginado (PostgREST corta em 1000 linhas).
async function paginar(montar) {
  const out = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await montar().range(de, de + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

// Vendas pelo DIA DA CAPTURA (hora local). `estabelecimentoIds`: um ou vários.
export function listarTransacoes({ estabelecimentoIds, dataInicial, dataFinal, apenasCapturas = false }) {
  const ids = [].concat(estabelecimentoIds || []).filter(Boolean);
  if (!ids.length) return Promise.resolve([]);
  return paginar(() => {
    let q = supabase.from('stone_transacoes').select(COLS_TX).in('estabelecimento_id', ids)
      .order('data_captura', { ascending: true }).order('id', { ascending: true });
    if (dataInicial) q = q.gte('data_captura', `${dataInicial} 00:00:00`);
    if (dataFinal) q = q.lte('data_captura', `${dataFinal} 23:59:59`);
    if (apenasCapturas) q = q.eq('capturada', true);
    return q;
  });
}

export function listarPagamentos({ estabelecimentoIds, dataInicial, dataFinal }) {
  const ids = [].concat(estabelecimentoIds || []).filter(Boolean);
  if (!ids.length) return Promise.resolve([]);
  return paginar(() => {
    let q = supabase.from('stone_pagamentos').select('id, estabelecimento_id, identificador, data_referencia, payment_id, wallet, valor, saldo_negativo, banco, agencia, conta')
      .in('estabelecimento_id', ids).order('data_referencia', { ascending: true }).order('id', { ascending: true });
    if (dataInicial) q = q.gte('data_referencia', dataInicial);
    if (dataFinal) q = q.lte('data_referencia', dataFinal);
    return q;
  });
}

export function listarEventos({ estabelecimentoIds, dataInicial, dataFinal }) {
  const ids = [].concat(estabelecimentoIds || []).filter(Boolean);
  if (!ids.length) return Promise.resolve([]);
  return paginar(() => {
    let q = supabase.from('stone_eventos').select('id, estabelecimento_id, identificador, data_referencia, secao, tipo_nome, descricao, valor, data_prevista, data_pagamento')
      .in('estabelecimento_id', ids).order('data_referencia', { ascending: true }).order('id', { ascending: true });
    if (dataInicial) q = q.gte('data_referencia', dataInicial);
    if (dataFinal) q = q.lte('data_referencia', dataFinal);
    return q;
  });
}
