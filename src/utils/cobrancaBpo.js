// Demonstrativo mensal de cobrança do BPO (migration 272, DECISIONS D38): período de
// apuração e cálculo. Puro (sem React/Supabase) para rodar nos testes.
//
// Regras do contrato (Anexo III e cláusula 10):
//  - competência = mês da cobrança; o período de apuração da parcela variável termina
//    no dia `dia_fim_periodo` desse mês e começa no dia seguinte do mês anterior
//    (ex.: dia 20 → de 21/12 a 20/01 para a competência 01);
//  - parcela fixa: valor cheio do mês; nos meses de início e de término, proporcional
//    aos dias de serviço no mês civil da competência;
//  - conta bancária: preço por conta e por mês; aplicação automática tem preço próprio;
//    vale o MÊS CIVIL da competência (o dia de fim do período NÃO se aplica às contas);
//    conta aberta ou encerrada durante o mês é cobrada em proporção aos dias;
//  - nota lançada: preço por nota lançada no período POR USUÁRIO DA CCI (migration 274,
//    D39). Ficam fora, listadas à parte: as tiradas à mão (com motivo), as lançadas por
//    quem não é da CCI e as que ainda não têm quem lançou identificado.
//  - título lançado pela CCI sem nota de entrada (275, D40): preço por título, só os que
//    a CCI marcou para cobrar; os marcados como serviço (276) aparecem como "Notas de
//    serviços lançados" e os demais como "Outras contas" (mesmo preço).

const DIA = 864e5;
const utc = (iso) => {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return isNaN(t) ? null : t;
};
const iso = (t) => new Date(t).toISOString().slice(0, 10);
export const arred2 = (v) => Math.round((Number(v) || 0) * 100 + Number.EPSILON) / 100;
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** Dias (inclusive) entre duas datas ISO; 0 se o intervalo é vazio. */
export function diasEntre(de, ate) {
  const a = utc(de), b = utc(ate);
  return a == null || b == null || b < a ? 0 : Math.round((b - a) / DIA) + 1;
}

/** Interseção de dois intervalos de datas ISO (fim null = em aberto). null se não se cruzam. */
export function intersecao(de1, ate1, de2, ate2) {
  const de = [de1, de2].filter(Boolean).sort().pop() || null;
  const fins = [ate1, ate2].filter(Boolean).sort();
  const ate = fins.length ? fins[0] : null;
  if (!de || !ate || de > ate) return null;
  return { de, ate, dias: diasEntre(de, ate) };
}

const okCompetencia = (c) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(c || ''));

/** Período de apuração da competência 'YYYY-MM': { de, ate, dias }. */
export function periodoDaCompetencia(competencia, diaFim = 20) {
  if (!okCompetencia(competencia)) throw new Error('Competência inválida (use AAAA-MM).');
  const d = Math.min(Math.max(Number(diaFim) || 20, 1), 28);
  const [a, m] = competencia.split('-').map(Number);
  const ate = Date.UTC(a, m - 1, d);
  const de = Date.UTC(a, m - 2, d) + DIA;
  return { de: iso(de), ate: iso(ate), dias: Math.round((ate - de) / DIA) + 1 };
}

/** Mês civil da competência: { de, ate, dias }. */
export function mesDaCompetencia(competencia) {
  if (!okCompetencia(competencia)) throw new Error('Competência inválida (use AAAA-MM).');
  const [a, m] = competencia.split('-').map(Number);
  const de = Date.UTC(a, m - 1, 1), ate = Date.UTC(a, m, 0);
  return { de: iso(de), ate: iso(ate), dias: Math.round((ate - de) / DIA) + 1 };
}

/** Competência do último período já encerrado em `hojeIso` ('YYYY-MM'). */
export function competenciaFechada(hojeIso, diaFim = 20) {
  const s = String(hojeIso || '').slice(0, 10);
  const [a, m, d] = s.split('-').map(Number);
  const fechou = d > (Number(diaFim) || 20);
  const t = Date.UTC(a, m - 1 - (fechou ? 0 : 1), 1);
  return iso(t).slice(0, 7);
}

export const TIPOS_CONTA = { corrente: 'Conta corrente', aplicacao: 'Aplicação financeira', automatica: 'Aplicação automática' };
export const rotuloTipoConta = (t) => TIPOS_CONTA[t] || t || '—';
export const rotuloCompetencia = (c) => (okCompetencia(c) ? `${c.slice(5, 7)}/${c.slice(0, 4)}` : '');
export const dataBR = (isoData) => (isoData ? String(isoData).slice(0, 10).split('-').reverse().join('/') : '');

/**
 * Situação da nota na cobrança: 'cobrada' (lançada por usuário da CCI), 'excluida' (tirada
 * à mão), 'nao_cci' (lançada por quem não é da CCI) ou 'sem_usuario' (não se sabe quem lançou).
 */
export function situacaoNota(n) {
  if (n?.excluida) return 'excluida';
  if (n?.da_cci) return 'cobrada';
  return String(n?.lancado_por || '').trim() ? 'nao_cci' : 'sem_usuario';
}
const MOTIVO_FORA = {
  excluida: (n) => n.motivo_exclusao || '',
  nao_cci: (n) => `lançada por ${String(n.lancado_por).trim()}, que não é usuário da CCI`,
  sem_usuario: () => 'sem quem lançou identificado',
};

/**
 * Calcula o demonstrativo da competência.
 * termo: linha de bpo_cobranca_termo; contas: bpo_cobranca_conta; notas: linhas de
 * bpo_cobranca_notas no período (com `excluida`, `lancado_por` e `da_cci`); titulos: linhas
 * de bpo_cobranca_titulos no período (lançados pela CCI sem nota, com `cobrar`).
 */
export function calcularDemonstrativo({ termo, contas = [], notas = [], titulos = [], competencia }) {
  if (!termo) throw new Error('A empresa ainda não tem termos de cobrança.');
  const periodo = periodoDaCompetencia(competencia, termo.dia_fim_periodo);
  const mes = mesDaCompetencia(competencia);
  const avisos = [];

  // Parcela fixa: proporcional aos dias de serviço no mês civil
  const servicoMes = intersecao(termo.data_inicio, termo.data_fim, mes.de, mes.ate);
  const fracao = servicoMes ? servicoMes.dias / mes.dias : 0;
  const itensFixa = (Array.isArray(termo.parcela_fixa) ? termo.parcela_fixa : [])
    .filter(i => String(i?.descricao || '').trim())
    .map(i => ({ descricao: String(i.descricao).trim(), valor_cheio: arred2(i.valor), valor: arred2(num(i.valor) * fracao) }));
  const fixa = {
    itens: itensFixa, dias_servico: servicoMes?.dias || 0, dias_mes: mes.dias, proporcional: fracao > 0 && fracao < 1,
    total: arred2(itensFixa.reduce((s, i) => s + i.valor, 0)),
  };
  if (!servicoMes) avisos.push(`Sem dias de serviço em ${rotuloCompetencia(competencia)}: a parcela fixa ficou zerada.`);
  else if (fixa.proporcional) avisos.push(`Parcela fixa proporcional: ${servicoMes.dias} de ${mes.dias} dias do mês.`);

  // Contas: dias dentro do MÊS CIVIL da competência e da vigência dos serviços
  // (o dia de fim do período vale só para notas e títulos)
  const vigPeriodo = intersecao(termo.data_inicio, termo.data_fim, periodo.de, periodo.ate);
  const vigMes = servicoMes;
  const linhasContas = [];
  for (const c of contas) {
    const uso = vigMes ? intersecao(c.data_inicio, c.data_fim, vigMes.de, vigMes.ate) : null;
    if (!uso) continue;
    const preco = c.tipo === 'automatica' ? num(termo.preco_conta_automatica) : num(termo.preco_conta);
    linhasContas.push({
      id: c.id, banco: c.banco, agencia: c.agencia || '', conta: c.conta || '', tipo: c.tipo,
      de: uso.de, ate: uso.ate, dias: uso.dias, dias_mes: mes.dias, proporcional: uso.dias < mes.dias,
      preco: arred2(preco), valor: arred2(preco * uso.dias / mes.dias),
    });
  }
  linhasContas.sort((a, b) => a.banco.localeCompare(b.banco) || a.conta.localeCompare(b.conta));
  const totalContas = arred2(linhasContas.reduce((s, c) => s + c.valor, 0));
  if (!contas.length) avisos.push('Nenhuma conta bancária cadastrada para a cobrança.');

  // Notas: lançadas no período e dentro da vigência, por usuário da CCI; as demais ficam listadas à parte
  const dentro = (n) => !!vigPeriodo && n.data_lancamento >= vigPeriodo.de && n.data_lancamento <= vigPeriodo.ate;
  const doPeriodo = notas.filter(dentro).map(n => ({ n, situacao: situacaoNota(n) }));
  const cobradas = doPeriodo.filter(x => x.situacao === 'cobrada');
  const fora = doPeriodo.filter(x => x.situacao !== 'cobrada');
  const linhaNota = ({ n, situacao }) => ({
    id: n.id, chave: n.chave_documento || '', fornecedor: n.razao_social_fornecedor || '', cnpj_fornecedor: n.cnpj_fornecedor || '',
    valor: arred2(n.valor), data_emissao: n.data_emissao || null, data_lancamento: n.data_lancamento,
    lancado_por: String(n.lancado_por || '').trim(),
    ...(situacao === 'cobrada' ? {} : { fora: situacao, motivo_exclusao: MOTIVO_FORA[situacao](n) }),
  });
  const precoNota = arred2(termo.preco_nota);
  const totalNotas = arred2(cobradas.length * precoNota);
  const semUsuario = fora.filter(x => x.situacao === 'sem_usuario').length;
  const naoCci = fora.filter(x => x.situacao === 'nao_cci').length;
  if (semUsuario) avisos.push(`${semUsuario} nota(s) sem quem lançou identificado ficaram fora da cobrança. Use "Identificar quem lançou".`);
  if (!cobradas.length && naoCci) avisos.push('Nenhuma nota do período foi lançada por usuário da CCI. Confira os usuários da CCI em "Termos e contas".');

  // Títulos sem nota lançados pela CCI: cobra os marcados, dentro da vigência
  const titDoPeriodo = titulos.filter(t => !!vigPeriodo && t.data_lancamento >= vigPeriodo.de && t.data_lancamento <= vigPeriodo.ate);
  const linhaTitulo = (t) => ({
    id: t.id, referencia: t.referencia || '', numero: t.numero || '', parcela: t.parcela || '', parcelas: t.parcelas || '',
    fornecedor: t.fornecedor || '', plano_conta: t.plano_conta || '', descricao: t.descricao || '', valor: arred2(t.valor),
    vencimento: t.vencimento || null, data_lancamento: t.data_lancamento, lancado_por: String(t.lancado_por || '').trim(),
    servico: !!t.servico,
  });
  const titCobrados = titDoPeriodo.filter(t => t.cobrar);
  const precoTitulo = arred2(termo.preco_titulo);
  const totalTitulos = arred2(titCobrados.length * precoTitulo);
  const qtdServicos = titCobrados.filter(t => t.servico).length;
  if (titCobrados.length && !precoTitulo) avisos.push('Há títulos marcados para cobrar, mas o preço por título está zerado nos termos.');

  return {
    competencia, periodo, mes,
    fixa, contas: linhasContas, total_contas: totalContas,
    notas: {
      quantidade: cobradas.length, preco: precoNota, total: totalNotas, lista: cobradas.map(linhaNota),
      excluidas: fora.map(linhaNota), sem_usuario: semUsuario, nao_cci: naoCci,
    },
    titulos: {
      quantidade: titCobrados.length, preco: precoTitulo, total: totalTitulos,
      // divisão do que é cobrado: serviços (marcados) × outras contas
      servicos: { quantidade: qtdServicos, total: arred2(qtdServicos * precoTitulo) },
      outras: { quantidade: titCobrados.length - qtdServicos, total: arred2((titCobrados.length - qtdServicos) * precoTitulo) },
      lista: titCobrados.map(linhaTitulo), nao_cobrados: titDoPeriodo.filter(t => !t.cobrar).map(linhaTitulo),
    },
    total: arred2(fixa.total + totalContas + totalNotas + totalTitulos),
    avisos,
  };
}

/**
 * Títulos cobrados divididos em serviços × outras contas. Usa a divisão gravada ou,
 * num demonstrativo emitido antes da 276, conta pela lista (sem marca = outras contas).
 */
export function divisaoTitulos(titulos) {
  if (!titulos) return null;
  if (titulos.servicos && titulos.outras) return { servicos: titulos.servicos, outras: titulos.outras };
  const preco = Number(titulos.preco) || 0;
  const qs = (titulos.lista || []).filter(t => t.servico).length;
  const qo = (titulos.quantidade || 0) - qs;
  return { servicos: { quantidade: qs, total: arred2(qs * preco) }, outras: { quantidade: qo, total: arred2(qo * preco) } };
}

/** Linhas do CSV das notas do demonstrativo. */
export const COLUNAS_NOTAS = [
  { campo: 'numero', titulo: 'Nº NF' },
  { campo: 'fornecedor', titulo: 'Fornecedor' },
  { campo: 'cnpj_fornecedor', titulo: 'CNPJ do fornecedor' },
  { campo: 'emissao', titulo: 'Emissão' },
  { campo: 'lancamento', titulo: 'Lançamento' },
  { campo: 'lancado_por', titulo: 'Lançada por' },
  { campo: 'valor', titulo: 'Valor da nota' },
  { campo: 'chave', titulo: 'Chave de acesso' },
];
export function linhasNotas(lista) {
  return (lista || []).map(n => ({
    numero: n.chave?.length === 44 ? String(Number(n.chave.slice(25, 34))) : '',
    fornecedor: n.fornecedor, cnpj_fornecedor: n.cnpj_fornecedor,
    emissao: dataBR(n.data_emissao), lancamento: dataBR(n.data_lancamento), lancado_por: n.lancado_por || '', valor: n.valor, chave: n.chave,
  }));
}
