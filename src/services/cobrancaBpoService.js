// Cobrança do BPO — demonstrativo mensal (migrations 272–274, DECISIONS D38 e D39).
// Termos de cobrança da empresa, contas bancárias cobradas, notas lançadas no
// período (só as de usuário da CCI são cobradas) e demonstrativos emitidos.
// Só CCI (admin nível 3 ou com a permissão 'contratos').

import { supabase } from '../lib/supabase';

const COLS_TERMO = 'cliente_id, ativo, data_inicio, data_fim, dia_fim_periodo, parcela_fixa, preco_conta, preco_conta_automatica, preco_nota, preco_titulo, observacoes, atualizado_em, atualizado_por_nome';
const COLS_CONTA = 'id, cliente_id, banco, agencia, conta, tipo, data_inicio, data_fim, atualizado_em, atualizado_por_nome';
const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : 0; };

// ─── Termos ──────────────────────────────────────────────────
export async function obterTermo(clienteId) {
  const { data, error } = await supabase.from('bpo_cobranca_termo').select(COLS_TERMO).eq('cliente_id', clienteId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function salvarTermo(clienteId, t) {
  if (!t?.data_inicio) throw new Error('Informe a data de início dos serviços.');
  if (t.data_fim && t.data_fim < t.data_inicio) throw new Error('A data de término é anterior ao início.');
  const itens = (t.parcela_fixa || [])
    .map(i => ({ descricao: String(i?.descricao || '').trim(), valor: num(i?.valor) }))
    .filter(i => i.descricao);
  const { data, error } = await supabase.from('bpo_cobranca_termo').upsert({
    cliente_id: clienteId, ativo: t.ativo !== false, data_inicio: t.data_inicio, data_fim: t.data_fim || null,
    dia_fim_periodo: Math.min(Math.max(parseInt(t.dia_fim_periodo, 10) || 20, 1), 28),
    parcela_fixa: itens, preco_conta: num(t.preco_conta), preco_conta_automatica: num(t.preco_conta_automatica),
    preco_nota: num(t.preco_nota), preco_titulo: num(t.preco_titulo), observacoes: String(t.observacoes || '').trim() || null,
  }, { onConflict: 'cliente_id' }).select(COLS_TERMO).single();
  if (error) throw new Error(error.message);
  return data;
}

// ─── Contas bancárias cobradas ───────────────────────────────
export async function listarContas(clienteId) {
  const { data, error } = await supabase.from('bpo_cobranca_conta').select(COLS_CONTA).eq('cliente_id', clienteId).order('banco').order('conta');
  if (error) throw error;
  return data || [];
}

export async function salvarConta(clienteId, c) {
  if (!String(c?.banco || '').trim()) throw new Error('Informe o banco.');
  if (!['corrente', 'aplicacao', 'automatica'].includes(c.tipo)) throw new Error('Escolha o tipo da conta.');
  if (!c.data_inicio) throw new Error('Informe desde quando a conta é conciliada.');
  if (c.data_fim && c.data_fim < c.data_inicio) throw new Error('A data de encerramento é anterior ao início.');
  const linha = {
    cliente_id: clienteId, banco: c.banco.trim(), agencia: String(c.agencia || '').trim() || null,
    conta: String(c.conta || '').trim() || null, tipo: c.tipo, data_inicio: c.data_inicio, data_fim: c.data_fim || null,
  };
  const q = c.id
    ? supabase.from('bpo_cobranca_conta').update(linha).eq('id', c.id)
    : supabase.from('bpo_cobranca_conta').insert(linha);
  const { error } = await q;
  if (error) throw new Error(error.message);
}

export async function excluirConta(id) {
  const { error } = await supabase.from('bpo_cobranca_conta').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── Notas lançadas no período ───────────────────────────────
export async function listarNotasPeriodo(clienteId, de, ate) {
  const todas = [];
  for (let inicio = 0; ; inicio += 1000) {
    const { data, error } = await supabase
      .rpc('bpo_cobranca_notas', { p_cliente: clienteId, p_de: de, p_ate: ate })
      .range(inicio, inicio + 999);
    if (error) throw error;
    todas.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return todas;
}

// ─── Quem lançou as notas ────────────────────────────────────
// Busca no sistema de gestão quem lançou as notas do período que ainda não têm
// usuário (Edge nf-usuario-lancamento). No Webposto a auditoria é consultada dia a
// dia: a função devolve `proximo_dia` enquanto houver o que consultar.
export async function identificarQuemLancou(clienteId, de, ate) {
  const soma = { pendentes: 0, identificadas: 0, sem_identificacao: 0, incompleta: false };
  let diaMax = null;
  for (let volta = 0; volta < 6; volta++) {
    const { data, error } = await supabase.functions.invoke('nf-usuario-lancamento', {
      body: { cliente_id: clienteId, data_de: de, data_ate: ate, dia_max: diaMax },
    });
    if (error) throw await erroDaFuncao(error);
    if (data?.error) throw new Error(data.error);
    if (volta === 0) soma.pendentes = data.pendentes || 0;
    soma.identificadas += data.identificadas || 0;
    soma.sem_identificacao = data.sem_identificacao || 0;
    diaMax = data.proximo_dia || null;
    if (!diaMax) break;
  }
  soma.incompleta = !!diaMax;
  return soma;
}

async function erroDaFuncao(error) {
  try {
    if (error.context && typeof error.context.json === 'function') {
      const body = await error.context.json();
      return new Error(body?.error || body?.detail || error.message);
    }
  } catch { /* mantém a mensagem original */ }
  return new Error(error.message || 'Falha ao consultar o sistema de gestão.');
}

// ─── Usuários da CCI no sistema de gestão (por rede) ─────────
const idsRede = (rede) => ({ p_chave: rede?.tipo === 'webposto' ? rede.id : null, p_as: rede?.tipo === 'webposto' ? null : rede?.id || null });

// Usuários que lançaram notas da rede + os já marcados como da CCI: [{ usuario, notas, ultima, cadastro_id }]
export async function listarUsuariosErp(rede) {
  const { data, error } = await supabase.rpc('bpo_cobranca_usuarios_erp', idsRede(rede));
  if (error) throw error;
  return data || [];
}

export async function marcarUsuarioCci(rede, usuario) {
  const nome = String(usuario || '').trim();
  if (!nome) throw new Error('Informe o nome do usuário como aparece no sistema de gestão.');
  const { p_chave, p_as } = idsRede(rede);
  const { error } = await supabase.from('bpo_cobranca_usuario_cci').insert({ chave_api_id: p_chave, as_rede_id: p_as, usuario: nome });
  if (error) throw new Error(/duplicate|unique/i.test(error.message) ? 'Este usuário já está marcado como da CCI nesta rede.' : error.message);
}

export async function desmarcarUsuarioCci(cadastroId) {
  const { error } = await supabase.from('bpo_cobranca_usuario_cci').delete().eq('id', cadastroId);
  if (error) throw new Error(error.message);
}

// ─── Títulos lançados pela CCI sem nota de entrada (275) ─────
// Lê na auditoria do Webposto os títulos do período (Edge bpo-titulos-cci); a função
// devolve `proximo_dia` enquanto houver dia por ler.
export async function lerTitulosErp(clienteId, de, ate) {
  const soma = { titulos: 0, excluidos: 0, incompleta: false };
  let diaMax = null;
  for (let volta = 0; volta < 6; volta++) {
    const { data, error } = await supabase.functions.invoke('bpo-titulos-cci', {
      body: { cliente_id: clienteId, data_de: de, data_ate: ate, dia_max: diaMax },
    });
    if (error) throw await erroDaFuncao(error);
    if (data?.error) throw new Error(data.error);
    soma.titulos += data.titulos || 0;
    soma.excluidos += data.excluidos || 0;
    diaMax = data.proximo_dia || null;
    if (!diaMax) break;
  }
  soma.incompleta = !!diaMax;
  return soma;
}

// TODOS os títulos sem nota de entrada incluídos no período (qualquer usuário), não
// excluídos no ERP; a CCI escolhe quais cobrar. Dia do lançamento = inclusão em Brasília.
const COLS_TITULO = 'id, referencia, numero, parcela, parcelas, fornecedor, plano_conta, descricao, valor, data_movimento, vencimento, lancado_por, lancado_em, cobrar, cobrar_alterado_por_nome, servico, servico_alterado_por_nome';
const diaBR = (ts) => new Date(ts).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
export async function listarTitulosPeriodo(clienteId, de, ate) {
  const desde = `${de}T03:00:00Z`;                                   // 00:00 em Brasília
  const fim = new Date(Date.parse(`${ate}T03:00:00Z`) + 864e5).toISOString();
  const todas = [];
  for (let inicio = 0; ; inicio += 1000) {
    const { data, error } = await supabase.from('bpo_cobranca_titulo').select(COLS_TITULO)
      .eq('cliente_id', clienteId).is('excluido_erp_em', null).gte('lancado_em', desde).lt('lancado_em', fim)
      .order('lancado_em').order('referencia').range(inicio, inicio + 999);
    if (error) throw error;
    todas.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return todas.map(t => ({ ...t, data_lancamento: diaBR(t.lancado_em) }));
}

export async function definirCobrancaTitulo(id, cobrar) {
  const { error } = await supabase.from('bpo_cobranca_titulo').update({ cobrar: !!cobrar }).eq('id', id);
  if (error) throw new Error(error.message);
}

// Marca se o título era lançamento de serviço (276): "Notas de serviços lançados" × "Outras contas"
export async function definirServicoTitulo(id, servico) {
  const { error } = await supabase.from('bpo_cobranca_titulo').update({ servico: !!servico }).eq('id', id);
  if (error) throw new Error(error.message);
}

// Tira a nota da cobrança (com motivo) ou devolve (motivo vazio).
export async function definirExclusaoNota(nfId, motivo) {
  const m = String(motivo || '').trim();
  if (!m) {
    const { error } = await supabase.from('bpo_cobranca_nota_excluida').delete().eq('nf_manifestacao_id', nfId);
    if (error) throw new Error(error.message);
    return;
  }
  if (m.length < 3) throw new Error('Explique o motivo (ao menos 3 letras).');
  // o banco carimba a empresa da nota; o valor enviado aqui é só para passar no NOT NULL
  const { data: nota, error: e1 } = await supabase.from('nf_manifestacao').select('cliente_id').eq('id', nfId).maybeSingle();
  if (e1) throw e1;
  if (!nota) throw new Error('Nota não encontrada.');
  const { error } = await supabase.from('bpo_cobranca_nota_excluida').insert({ nf_manifestacao_id: nfId, cliente_id: nota.cliente_id, motivo: m });
  if (error) throw new Error(error.message);
}

// ─── Demonstrativos emitidos ─────────────────────────────────
const COLS_DEMO = 'id, cliente_id, competencia, periodo_de, periodo_ate, total, emitido_em, emitido_por_nome';

export async function listarDemonstrativos(clienteId) {
  const { data, error } = await supabase.from('bpo_cobranca_demonstrativo').select(COLS_DEMO).eq('cliente_id', clienteId).order('competencia', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function obterDemonstrativo(clienteId, competencia) {
  const { data, error } = await supabase.from('bpo_cobranca_demonstrativo').select(`${COLS_DEMO}, dados`)
    .eq('cliente_id', clienteId).eq('competencia', `${competencia}-01`).maybeSingle();
  if (error) throw error;
  return data;
}

// Grava a fotografia do cálculo. Um por empresa e competência (o banco recusa o segundo).
export async function emitirDemonstrativo(clienteId, calculo, cabecalho) {
  const { data, error } = await supabase.from('bpo_cobranca_demonstrativo').insert({
    cliente_id: clienteId, competencia: `${calculo.competencia}-01`,
    periodo_de: calculo.periodo.de, periodo_ate: calculo.periodo.ate, total: calculo.total,
    dados: { ...calculo, cabecalho },
  }).select(`${COLS_DEMO}, dados`).single();
  if (error) {
    throw new Error(/duplicate|unique/i.test(error.message) ? 'Já existe um demonstrativo emitido para esta competência.' : error.message);
  }
  return data;
}

export async function excluirDemonstrativo(id) {
  const { error } = await supabase.from('bpo_cobranca_demonstrativo').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
