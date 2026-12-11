// BPO · CONTAS A PAGAR — agenda de pagamentos + acompanhamento da autorização.
// Títulos: direto do ERP (a CCI lança lá). Webposto = TITULO_PAGAR (pendentes)
// da Quality; Autosystem = Edge Function autosystem-contas-pagar (em aberto).
// Status (incluída no banco / autorizada): tabela bpo_contas_pagar_status
// (migração 214). Sem linha = a incluir. Pago = some do ERP como pendente.
import { supabase } from '../lib/supabase';
import * as qualityApi from './qualityApiService';
import * as mapService from './mapeamentoService';
import * as autosystemService from './autosystemService';
import * as contasBancariasService from './clienteContasBancariasService';
import { vencimentoEfetivoIso } from '../utils/diasUteis';

const COLS = 'id, cliente_id, titulo_chave, status, vencimento, data_pagamento, conta_pagamento, valor, fornecedor, documento, observacao, incluida_em, incluida_por_nome, autorizada_em, autorizada_por_nome, updated_at';

const num = (v) => {
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const iso10 = (v) => (v ? String(v).slice(0, 10) : null);

// ─── Normalização (mesmos campos p/ os dois ERPs) ────────────
// { chave, clienteId, empresaNome, vencimento, vencimentoEfetivo, valor,
//   fornecedor, documento, parcela, historico, conta, emissao }
function normalizarWebposto(t, emp, fornecedores, plano = new Map()) {
  const pc = t.planoContaGerencialCodigo != null ? plano.get(String(t.planoContaGerencialCodigo)) : null;
  const cod = t.tituloPagarCodigo ?? t.codigo ?? null;
  const fornCod = t.fornecedorCodigo ?? t.codigoFornecedor ?? t.pessoaCodigo ?? t.codigoPessoa ?? null;
  const venc = iso10(t.dataVencimento || t.vencimento || t.dataVenc || t.data_vencimento);
  const p = t.parcela ?? t.numeroParcela ?? t.parcelaAtual ?? null;
  const tot = t.totalParcelas ?? t.quantidadeParcelas ?? null;
  return {
    chave: cod != null ? String(cod) : null,
    clienteId: emp.id,
    empresaNome: emp.nome,
    vencimento: venc,
    vencimentoEfetivo: vencimentoEfetivoIso(venc) || venc,
    valor: num(t.valorSaldo ?? t.saldo ?? t.valorAberto ?? t.valorPendente ?? t.valor ?? t.valorTitulo ?? t.valorOriginal),
    fornecedor: t.fornecedorNome || t.fornecedor || t.nomeFornecedor || t.razao || t.razaoSocial || t.fantasia
      || (fornCod != null ? fornecedores.get(fornCod) : '') || 'Fornecedor',
    documento: String(t.numeroDocumento || t.documento || t.numeroTitulo || t.nrDocumento || t.nrTitulo || t.titulo || ''),
    parcela: p && tot ? `${p}/${tot}` : (p ? String(p) : ''),
    historico: t.historico || t.observacao || t.observacoes || t.descricao || '',
    // conta gerencial (plano de contas gerencial do Webposto)
    conta: t.planoContaGerencialDescricao || pc?.nome || (t.planoContaGerencialCodigo != null ? `Conta #${t.planoContaGerencialCodigo}` : ''),
    contaCodigo: t.planoContaGerencialNivel || pc?.hierarquia || '',
    emissao: iso10(t.dataEmissao || t.emissao || t.dataCadastro || t.data_emissao),
  };
}

function normalizarAutosystem(t, emp) {
  const venc = iso10(t.vencto);
  return {
    chave: t.grid != null ? String(t.grid) : null,
    clienteId: emp.id,
    empresaNome: emp.nome,
    vencimento: venc,
    vencimentoEfetivo: vencimentoEfetivoIso(venc) || venc,
    valor: num(t.valor),
    fornecedor: t.pessoa_nome || 'Fornecedor',
    documento: String(t.documento || ''),
    parcela: '',
    historico: t.obs || '',
    // conta gerencial = conta debitada no Autosystem (motivo como apoio)
    conta: t.debito_nome || t.motivo_nome || '',
    contaCodigo: t.debito_codigo ? String(t.debito_codigo) : '',
    emissao: iso10(t.data),
  };
}

// Busca os títulos em aberto de várias empresas da MESMA rede.
// tipo 'webposto': empresas com chave_api_id + empresa_codigo.
// tipo 'autosystem': empresas com empresa_codigo (rede = emp.as_rede_id ou redeId).
// onProgresso(feitos, total) opcional. Devolve { titulos, erros: [texto] }.
export async function buscarTitulosErp({ tipo, empresas, redeId = null, onProgresso }) {
  const lista = (empresas || []).filter(e => e.empresa_codigo != null && e.empresa_codigo !== '');
  const erros = [];
  let feitos = 0;
  const tick = (total) => { feitos += 1; onProgresso?.(feitos, total); };

  if (tipo === 'autosystem') {
    const total = lista.length;
    onProgresso?.(0, total);
    const res = await Promise.allSettled(lista.map(emp =>
      autosystemService.buscarContasPagar(emp.as_rede_id || redeId, emp.empresa_codigo, {})
        .then(cs => cs.map(c => normalizarAutosystem(c, emp)))
        .finally(() => tick(total))));
    const titulos = [];
    res.forEach((r, i) => {
      if (r.status === 'fulfilled') titulos.push(...r.value);
      else erros.push(`${lista[i].nome}: ${r.reason?.message || 'falha'}`);
    });
    return { titulos: titulos.filter(t => t.chave), erros };
  }

  // Webposto: 1 fetch de fornecedores por chave + 1 de títulos por empresa
  const chaves = await mapService.listarChavesApi();
  const porId = new Map((chaves || []).map(c => [c.id, c]));
  const chavesIds = [...new Set(lista.map(e => e.chave_api_id).filter(Boolean))];
  const total = chavesIds.length + lista.length;
  onProgresso?.(0, total);

  // Catálogos por chave: fornecedores + plano de contas gerencial (nome da conta)
  const catalogos = new Map(await Promise.all(chavesIds.map(async (id) => {
    const ch = porId.get(id);
    const mapa = new Map();
    const plano = new Map();
    if (ch) {
      const [fs, pcs] = await Promise.all([
        qualityApi.buscarFornecedoresQuality(ch.chave).catch(() => []),
        qualityApi.buscarPlanoContasGerencial(ch.chave).catch(() => []),
      ]);
      (fs || []).forEach(f => {
        const cod = f.fornecedorCodigo ?? f.codigo;
        if (cod != null) mapa.set(cod, f.razao || f.fantasia || f.nome || `Fornecedor #${cod}`);
      });
      (pcs || []).forEach(pc => {
        const cod = pc.codigo ?? pc.planoContaGerencialCodigo;
        const nome = pc.descricao ?? pc.nome ?? pc.planoContaGerencialDescricao;
        if (cod != null && nome) plano.set(String(cod), { nome, hierarquia: pc.hierarquia || '' });
      });
    }
    tick(total);
    return [id, { forns: mapa, plano }];
  })));

  const res = await Promise.allSettled(lista.map(async (emp) => {
    try {
      const ch = porId.get(emp.chave_api_id);
      if (!ch) throw new Error('chave da API Webposto não encontrada');
      const dados = await qualityApi.buscarTitulosPagar(ch.chave, { empresaCodigo: emp.empresa_codigo, apenasPendente: true });
      const cat = catalogos.get(emp.chave_api_id) || { forns: new Map(), plano: new Map() };
      return (dados || []).map(t => normalizarWebposto(t, emp, cat.forns, cat.plano));
    } finally { tick(total); }
  }));
  const titulos = [];
  res.forEach((r, i) => {
    if (r.status === 'fulfilled') titulos.push(...r.value);
    else erros.push(`${lista[i].nome}: ${r.reason?.message || 'falha'}`);
  });
  return { titulos: titulos.filter(t => t.chave), erros };
}

// ─── Status ──────────────────────────────────────────────────
const chaveStatus = (clienteId, tituloChave) => `${clienteId}|${tituloChave}`;
export { chaveStatus };

// Map "clienteId|tituloChave" → linha de status
export async function listarStatus(clienteIds) {
  const ids = (clienteIds || []).filter(Boolean);
  if (!ids.length) return new Map();
  const { data, error } = await supabase
    .from('bpo_contas_pagar_status')
    .select(COLS)
    .in('cliente_id', ids);
  if (error) throw error;
  return new Map((data || []).map(r => [chaveStatus(r.cliente_id, r.titulo_chave), r]));
}

// CCI: marca títulos como incluídos no banco (aguardando autorização).
// Guarda a foto do título (valor/vencimento/fornecedor/documento).
// t.dataPagamento: dia programado no banco (antecipa/posterga); null = no vencimento.
export async function marcarIncluidas(titulos, { usuarioNome = '', observacao = '' } = {}) {
  if (!titulos?.length) return [];
  const { data, error } = await supabase
    .from('bpo_contas_pagar_status')
    .upsert(titulos.map(t => ({
      cliente_id: t.clienteId,
      titulo_chave: t.chave,
      status: 'incluida',
      vencimento: t.vencimento,
      data_pagamento: t.dataPagamento || null,
      conta_pagamento: limparConta(t.contaPagamento),
      valor: t.valor,
      fornecedor: t.fornecedor,
      documento: t.documento || null,
      observacao: observacao?.trim()?.slice(0, 500) || null,
      incluida_por_nome: usuarioNome || null,
    })), { onConflict: 'cliente_id,titulo_chave' })
    .select(COLS);
  if (error) throw error;
  return data || [];
}

// Conta bancária do pagamento: o NOME da conta (até 120), escolhido entre as
// contas bancárias do cadastro do cliente (listarContasBancariasCadastro).
export const limparConta = (c) => String(c ?? '').trim().slice(0, 120) || null;

// Contas bancárias do cadastro do cliente (por rede):
//   Webposto  → Clientes › Contas bancárias (cliente_contas_bancarias, tipo
//               bancária/aplicação, ativas);
//   Autosystem → contas caixa/banco da rede (as_rede_conta_caixa_banco).
// Devolve os nomes, ordenados.
export async function listarContasBancariasCadastro({ tipo, empresas, redeId = null }) {
  const nome = (d, cod) => String(d || '').trim() || `Conta ${cod}`;
  if (tipo === 'autosystem') {
    const rede = redeId || (empresas || []).find(e => e.as_rede_id)?.as_rede_id;
    const contas = await autosystemService.listarContasCaixaBancoRede(rede);
    return [...new Set(contas.map(c => nome(c.nome, c.codigo)))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }
  const chaves = [...new Set((empresas || []).map(e => e.chave_api_id).filter(Boolean))];
  const listas = await Promise.all(chaves.map(id => contasBancariasService.listarPorRede(id)));
  const contas = listas.flat().filter(c => c.ativo !== false && contasBancariasService.TIPOS_PARA_CONCILIACAO.includes(c.tipo));
  return [...new Set(contas.map(c => nome(c.descricao, c.conta_codigo)))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

// ─── Saldo e favorita das contas de pagamento (migração 265) ─
// Por rede: { chave_api_id } (Webposto) ou { as_rede_id } (Autosystem).
export function redeDasContas({ tipo, empresas, redeId = null }) {
  if (tipo === 'autosystem') {
    const id = redeId || (empresas || []).find(e => e.as_rede_id)?.as_rede_id;
    return id ? { as_rede_id: id } : null;
  }
  const id = (empresas || []).find(e => e.chave_api_id)?.chave_api_id;
  return id ? { chave_api_id: id } : null;
}
const COLS_CONTA_BANCO = 'id, chave_api_id, as_rede_id, conta, saldo, saldo_em, saldo_por_nome, favorita, updated_at';
const filtroRede = (q, rede) => (rede.as_rede_id ? q.eq('as_rede_id', rede.as_rede_id) : q.eq('chave_api_id', rede.chave_api_id));

// Map nome da conta → { saldo, saldo_em, saldo_por_nome, favorita }
export async function listarInfoContas(rede) {
  if (!rede) return new Map();
  const { data, error } = await filtroRede(supabase.from('bpo_cp_conta_banco').select(COLS_CONTA_BANCO), rede);
  if (error) throw error;
  return new Map((data || []).map(r => [r.conta, { ...r, saldo: r.saldo == null ? null : Number(r.saldo) }]));
}

// Grava campos da linha da conta (cria se não existir). Sem upsert: os
// índices únicos são parciais (XOR rede), e o PostgREST não os usa no onConflict.
async function gravarConta(rede, conta, campos) {
  const nome = limparConta(conta);
  if (!rede || !nome) throw new Error('Conta inválida');
  const { data: atual, error: e1 } = await filtroRede(supabase.from('bpo_cp_conta_banco').select('id'), rede).eq('conta', nome).maybeSingle();
  if (e1) throw e1;
  const q = atual
    ? supabase.from('bpo_cp_conta_banco').update(campos).eq('id', atual.id)
    : supabase.from('bpo_cp_conta_banco').insert({ ...rede, conta: nome, ...campos });
  const { error } = await q;
  if (error) throw error;
}

// CCI: saldo atual da conta (null = apaga).
export async function salvarSaldoConta(rede, conta, saldo, { usuarioNome = '' } = {}) {
  const v = saldo === null || saldo === '' || saldo === undefined ? null : Number(saldo);
  if (v !== null && !Number.isFinite(v)) throw new Error('Saldo inválido');
  await gravarConta(rede, conta, {
    saldo: v,
    saldo_em: v === null ? null : new Date().toISOString(),
    saldo_por_nome: v === null ? null : (usuarioNome || null),
  });
}

// CCI: conta favorita da rede (1 só). favorita=false desmarca.
export async function definirContaFavorita(rede, conta, favorita = true) {
  if (!rede) throw new Error('Rede não encontrada');
  if (favorita) {
    const { error } = await filtroRede(supabase.from('bpo_cp_conta_banco').update({ favorita: false }), rede).eq('favorita', true);
    if (error) throw error;
  }
  await gravarConta(rede, conta, { favorita: !!favorita });
}

// CCI: muda a data de pagamento programada de títulos já incluídos.
// dataPagamento null = volta a pagar no vencimento.
// contaPagamento: undefined = mantém a conta de cada título; '' = limpa.
export async function reprogramarPagamento(titulos, dataPagamento, contaPagamento) {
  const porCliente = agruparPorCliente(titulos);
  const linhas = [];
  const upd = { data_pagamento: dataPagamento || null };
  if (contaPagamento !== undefined) upd.conta_pagamento = limparConta(contaPagamento);
  for (const [clienteId, chaves] of porCliente) {
    const { data, error } = await supabase
      .from('bpo_contas_pagar_status')
      .update(upd)
      .eq('cliente_id', clienteId)
      .in('titulo_chave', chaves)
      .select(COLS);
    if (error) throw error;
    linhas.push(...(data || []));
  }
  return linhas;
}

function agruparPorCliente(titulos) {
  const m = new Map();
  (titulos || []).forEach(t => {
    if (!m.has(t.clienteId)) m.set(t.clienteId, []);
    m.get(t.clienteId).push(t.chave);
  });
  return m;
}

// CCI: desfaz a inclusão (volta para "a incluir").
export async function desfazerInclusao(titulos) {
  const porCliente = new Map();
  (titulos || []).forEach(t => {
    if (!porCliente.has(t.clienteId)) porCliente.set(t.clienteId, []);
    porCliente.get(t.clienteId).push(t.chave);
  });
  for (const [clienteId, chaves] of porCliente) {
    const { error } = await supabase
      .from('bpo_contas_pagar_status')
      .delete()
      .eq('cliente_id', clienteId)
      .in('titulo_chave', chaves);
    if (error) throw error;
  }
}

// Cliente (ou CCI): marca como autorizada no banco, ou volta para aguardando.
// Só títulos que já estão incluídos (têm linha de status).
export async function definirAutorizacao(titulos, autorizada, { usuarioNome = '' } = {}) {
  const porCliente = new Map();
  (titulos || []).forEach(t => {
    if (!porCliente.has(t.clienteId)) porCliente.set(t.clienteId, []);
    porCliente.get(t.clienteId).push(t.chave);
  });
  const linhas = [];
  for (const [clienteId, chaves] of porCliente) {
    const { data, error } = await supabase
      .from('bpo_contas_pagar_status')
      .update({
        status: autorizada ? 'autorizada' : 'incluida',
        autorizada_por_nome: autorizada ? (usuarioNome || null) : null,
      })
      .eq('cliente_id', clienteId)
      .in('titulo_chave', chaves)
      .select(COLS);
    if (error) throw error;
    linhas.push(...(data || []));
  }
  return linhas;
}

// ─── Contas fora do sistema (migração 244) ───────────────────
// Registradas pela CCI no dia de pagamento: boleto do DDA que NÃO será pago
// (com motivo) ou pagamento agendado no banco pelo próprio proprietário.
export const TIPOS_AVULSO = {
  incluida_proprietario: { rotulo: 'Incluída no banco pelo proprietário', curto: 'Pelo proprietário' },
  dda_nao_pagar: { rotulo: 'Boleto no DDA que não será pago', curto: 'DDA · não será pago' },
};
const COLS_AVULSO = 'id, cliente_id, tipo, dia_pagamento, conta_pagamento, fornecedor, documento, vencimento, valor, motivo, criado_por_nome, created_at, updated_at';

export async function listarAvulsos(clienteIds) {
  const ids = (clienteIds || []).filter(Boolean);
  if (!ids.length) return [];
  const { data, error } = await supabase
    .from('bpo_contas_pagar_avulsos')
    .select(COLS_AVULSO)
    .in('cliente_id', ids)
    .order('dia_pagamento')
    .order('created_at');
  if (error) throw error;
  return data || [];
}

// CCI: cria (sem id) ou altera (com id).
export async function salvarAvulso(a, { usuarioNome = '' } = {}) {
  const payload = {
    cliente_id: a.cliente_id,
    tipo: a.tipo,
    dia_pagamento: a.dia_pagamento,
    fornecedor: String(a.fornecedor || '').trim().slice(0, 200),
    documento: String(a.documento || '').trim() || null,
    vencimento: a.vencimento || null,
    valor: num(a.valor),
    motivo: String(a.motivo || '').trim().slice(0, 500) || null,
    conta_pagamento: a.tipo === 'dda_nao_pagar' ? null : limparConta(a.conta_pagamento),
  };
  const q = a.id
    ? supabase.from('bpo_contas_pagar_avulsos').update(payload).eq('id', a.id)
    : supabase.from('bpo_contas_pagar_avulsos').insert({ ...payload, criado_por_nome: usuarioNome || null });
  const { data, error } = await q.select(COLS_AVULSO).single();
  if (error) throw error;
  return data;
}

export async function excluirAvulso(id) {
  const { error } = await supabase.from('bpo_contas_pagar_avulsos').delete().eq('id', id);
  if (error) throw error;
}

// ─── Relatório do pagamento do dia (texto p/ WhatsApp) ───────
// secoes: { cci: [títulos marcados p/ o dia], proprietario: [avulsos], dda: [avulsos] }
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dBR = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '');
const somaV = (l) => l.reduce((s, x) => s + num(x.valor), 0);

// Agrupa títulos pela conta bancária do pagamento (st.conta_pagamento ou
// conta_pagamento). Sem conta vai por último. [{ conta, itens }]
export function agruparPorConta(lista) {
  const m = new Map();
  (lista || []).forEach(t => {
    const c = t.st?.conta_pagamento || t.conta_pagamento || '';
    if (!m.has(c)) m.set(c, []);
    m.get(c).push(t);
  });
  return [...m.entries()]
    .sort(([a], [b]) => (!a) - (!b) || a.localeCompare(b, 'pt-BR'))
    .map(([conta, itens]) => ({ conta, itens }));
}

// saldos (opcional, migração 265): Map conta → { saldo, saldo_em }. Com saldo
// informado, cada conta mostra o saldo atual e quanto sobra depois do dia
// (títulos da CCI + pagamentos do proprietário nessa conta).
export function textoRelatorioWhatsapp({ dia, diaSemana, titulo, secoes, multiEmpresa = false, saldos = null }) {
  const { cci = [], proprietario = [], dda = [] } = secoes || {};
  const emp = (x) => (multiEmpresa && x.empresaNome ? ` [${x.empresaNome}]` : '');
  const venc = (x) => (x.vencimento ? ` · venc. ${dBR(x.vencimento).slice(0, 5)}` : '');
  const L = [];
  L.push(`*Pagamento de ${diaSemana.toLowerCase()}, ${dBR(dia)}*`);
  if (titulo) L.push(`_${titulo}_`);
  L.push('');

  L.push(`*Contas incluídas pela CCI para autorização* (${cci.length} · ${brl(somaV(cci))})`);
  if (!cci.length) L.push('Nenhuma.');
  const grupos = agruparPorConta(cci);
  grupos.forEach(g => {
    if (grupos.length > 1 || g.conta) L.push(`
🏦 *${g.conta || 'Conta não informada'}* (${g.itens.length} · ${brl(somaV(g.itens))})`);
    const s = g.conta ? saldos?.get(g.conta) : null;
    if (s?.saldo != null) {
      const depois = Number(s.saldo) - somaV(g.itens) - somaV(proprietario.filter(a => a.conta_pagamento === g.conta));
      const em = s.saldo_em ? ` (em ${new Date(s.saldo_em).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })})` : '';
      L.push(`Saldo atual: ${brl(s.saldo)}${em} · depois dos pagamentos: ${brl(depois)}${depois < 0 ? ' ⚠️ *saldo insuficiente*' : ''}`);
    }
    g.itens.forEach(t => L.push(`• ${t.fornecedor}${emp(t)} — ${brl(t.valor)}${venc(t)}${t.situacao === 'autorizada' ? ' · autorizada' : ' · aguardando autorização'}`));
  });

  if (proprietario.length) {
    L.push('');
    L.push(`*Incluídas no banco pelo proprietário* (${proprietario.length} · ${brl(somaV(proprietario))})`);
    proprietario.forEach(a => L.push(`• ${a.fornecedor}${emp(a)} — ${brl(a.valor)}${venc(a)}${a.motivo ? `\n  _${a.motivo}_` : ''}`));
  }

  L.push('');
  L.push(`*Total do pagamento: ${brl(somaV(cci) + somaV(proprietario))}*`);

  if (dda.length) {
    L.push('');
    L.push(`*Boletos no DDA que NÃO serão pagos* (${dda.length} · ${brl(somaV(dda))})`);
    dda.forEach(a => L.push(`• ${a.fornecedor}${emp(a)} — ${brl(a.valor)}${venc(a)}\n  Motivo: ${a.motivo || '—'}`));
  }
  return L.join('\n');
}

// ─── Dias de pagamento por empresa (migração 216) ────────────
// Map clienteId → [dias da semana] (0=dom … 6=sáb). Sem linha/vazio = qualquer dia útil.
export async function listarDiasPagamento(clienteIds) {
  const ids = (clienteIds || []).filter(Boolean);
  if (!ids.length) return new Map();
  const { data, error } = await supabase
    .from('bpo_contas_pagar_config')
    .select('cliente_id, dias_pagamento')
    .in('cliente_id', ids);
  if (error) throw error;
  return new Map((data || []).map(r => [r.cliente_id, (r.dias_pagamento || []).map(Number).sort()]));
}

// CCI: itens [{ clienteId, dias: [0..6] }]
export async function salvarDiasPagamento(itens) {
  if (!itens?.length) return;
  const { error } = await supabase
    .from('bpo_contas_pagar_config')
    .upsert(itens.map(i => ({
      cliente_id: i.clienteId,
      dias_pagamento: [...new Set((i.dias || []).map(Number))].filter(d => d >= 0 && d <= 6).sort(),
    })), { onConflict: 'cliente_id' });
  if (error) throw error;
}
