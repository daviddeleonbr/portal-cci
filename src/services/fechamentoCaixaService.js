// FECHAMENTO DE CAIXA do cliente — fechamento geral do dia (ou de um turno):
// vendas × formas de recebimento, acréscimos/descontos, devoluções (Autosystem)
// ou vendas canceladas (Webposto) e aferições. Direto do sistema do cliente,
// para qualquer dia. Mesmas regras da Conciliação de caixas do admin
// (BpoConciliacaoCaixas) e do antigo Resumo de caixa:
//   Webposto  — VENDA(A/C), VENDA_ITEM, CARTAO, CAIXA, CAIXA_APRESENTADO,
//               VENDA_FORMA_PAGAMENTO, ABASTECIMENTO (afericao=true), PRODUTO/GRUPO/BICO
//   Autosystem — autosystem-vendas (lancto V/DC), autosystem-recebimentos (movto),
//               autosystem-bombas (aferições: lancto operacao 'A', só litros)
// Sobras/faltas por funcionário: mesma regra do Relatório geral dos caixas
// (utils/relatorioGeralCaixas) — Webposto por vales (caixa consolidado) ou caixas
// individuais; Autosystem pelo responsável do PDV/turno.
//
// carregar(...) busca os dados brutos do dia; montar(bruto, turno) calcula —
// trocar de turno não busca de novo.
import * as qualityApi from './qualityApiService';
import * as mapService from './mapeamentoService';
import * as autosystemService from './autosystemService';
import { classificarItem } from './mapeamentoVendasService';
import { difPorFuncionario, difPorVale } from '../utils/relatorioGeralCaixas';

export const CATEGORIAS = [
  ['combustivel', 'Combustíveis'],
  ['automotivos', 'Automotivos (pista)'],
  ['conveniencia', 'Conveniência'],
  ['outros', 'Outros'],
];

const num = (v) => Number(v || 0);
const soma = (lista, f = x => x) => lista.reduce((s, x) => s + num(f(x)), 0);

// Categorias das formas de recebimento (agrupam a lista da tela)
export const CATEGORIAS_FORMA = [
  ['dinheiro', 'Dinheiro'],
  ['cartao', 'Cartões e PIX'],
  ['a_prazo', 'A prazo'],
  ['cheque', 'Cheques'],
  ['outros', 'Outras formas'],
];

// Agrupa as formas (já ordenadas) por categoria, com a participação de cada uma
export function agruparFormas(recebimentos = [], totalRecebido = 0) {
  const grupos = new Map(CATEGORIAS_FORMA.map(([k, l]) => [k, { chave: k, rotulo: l, valor: 0, formas: [] }]));
  recebimentos.forEach(r => {
    const g = grupos.get(r.tipo) || grupos.get('outros');
    g.valor += num(r.valor);
    g.formas.push(r);
  });
  return [...grupos.values()].filter(g => g.formas.length > 0)
    .map(g => ({ ...g, pct: totalRecebido ? (g.valor / totalRecebido) * 100 : 0,
      formas: [...g.formas].sort((a, b) => b.valor - a.valor) }));
}

// Acumulador de sobra/falta por funcionário (chave estável + nome + turnos)
function novoSobraFalta() {
  const mapa = new Map();
  const lancar = (chave, nome, valor, turnoRot) => {
    if (Math.abs(valor) <= 0.005) return;
    const g = mapa.get(chave) || { chave, nome, sobra: 0, falta: 0, turnos: new Set() };
    if (valor > 0) g.sobra += valor; else g.falta += -valor;
    if (turnoRot) g.turnos.add(turnoRot);
    if (!mapa.has(chave)) mapa.set(chave, g);
  };
  const fechar = (aviso = null) => {
    const funcionarios = [...mapa.values()]
      .map(g => ({ ...g, saldo: g.sobra - g.falta, turnos: [...g.turnos] }))
      .sort((a, b) => (b.sobra + b.falta) - (a.sobra + a.falta) || a.nome.localeCompare(b.nome));
    return { funcionarios, sobra: soma(funcionarios, x => x.sobra), falta: soma(funcionarios, x => x.falta), aviso };
  };
  return { lancar, fechar };
}

// Vendas a prazo agrupadas por cliente (para o detalhamento da categoria "A prazo").
// `total` = soma identificada; o que faltar para o valor da categoria aparece na tela
// como "sem cliente identificado".
function novoPrazoPorCliente() {
  const mapa = new Map();
  const lancar = (chave, nome, valor) => {
    if (Math.abs(valor) <= 0.004) return;
    const g = mapa.get(chave) || { chave, nome, valor: 0, qtd: 0 };
    g.valor += valor; g.qtd += 1;
    if (!mapa.has(chave)) mapa.set(chave, g);
  };
  const fechar = (aviso = null) => {
    const clientes = [...mapa.values()].sort((a, b) => b.valor - a.valor);
    return { clientes, total: soma(clientes, c => c.valor), aviso };
  };
  return { lancar, fechar };
}

// Formas do fechamento do Webposto (CAIXA_APRESENTADO). Cartão vem do CARTAO
// (por administradora); dinheiro usa o APRESENTADO (o que foi entregue).
const CAMPOS_CAIXA = [
  ['dinheiro', 'Dinheiro', 'dinheiro', 'dinheiroApresentado'],
  ['notaPrazo', 'Nota a prazo', 'a_prazo'],
  ['cheque', 'Cheque', 'cheque'],
  ['chequePre', 'Cheque pré', 'cheque'],
  ['cartaFrete', 'Carta frete', 'outros'],
  ['valeCliente', 'Vale cliente', 'outros'],
  ['prePag', 'Pré-pago', 'outros'],
  ['transfBanc', 'Transferência bancária', 'outros'],
  ['transfDeb', 'Transferência (débito)', 'outros'],
  ['emprestimo', 'Empréstimo', 'outros'],
  ['valeFun', 'Vale funcionário', 'outros'],
  ['despesa', 'Despesas do caixa', 'outros'],
  ['chequePagar', 'Cheque a pagar', 'outros'],
  ['fundoCxDeb', 'Fundo de caixa', 'outros'],
];
const ORDEM_TIPO = { dinheiro: 0, cartao: 1, a_prazo: 2, cheque: 3, outros: 4 };

function classificarForma(nome) {
  const n = String(nome || '').toUpperCase();
  if (/DINHEIRO|ESPECIE|ESPÉCIE/.test(n)) return 'dinheiro';
  if (/CARTAO|CARTÃO|CREDITO|CRÉDITO|DEBITO|DÉBITO|PIX/.test(n)) return 'cartao';
  if (/CHEQUE/.test(n)) return 'cheque';
  if (/PRAZO/.test(n)) return 'a_prazo';
  return 'outros';
}

function ordenarFormas(lista) {
  return lista.filter(f => Math.abs(f.valor) > 0.004)
    .sort((a, b) => (ORDEM_TIPO[a.tipo] ?? 9) - (ORDEM_TIPO[b.tipo] ?? 9) || b.valor - a.valor);
}

const horaDe = (s) => {
  if (!s) return '';
  const m = String(s).match(/(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : '';
};

// ─── Carregar (dados brutos do dia) ──────────────────────────
export async function carregar(cliente, data, tipoCliente, { forcar = false } = {}) {
  if (forcar) qualityApi.limparCacheTransacional();
  return tipoCliente === 'autosystem' ? carregarAutosystem(cliente, data) : carregarWebposto(cliente, data);
}

async function carregarWebposto(cliente, data) {
  const chaves = await mapService.listarChavesApi();
  const chave = chaves.find(c => c.id === cliente.chave_api_id)?.chave;
  if (!chave) throw new Error('Integração Webposto não configurada para esta empresa.');
  const f = { dataInicial: data, dataFinal: data, empresaCodigo: cliente.empresa_codigo };
  const [vendas, canceladas, itens, cartoes, caixas, apresentados, formas, abastecimentos, produtos, grupos, bicos, adms, funcionarios, individuais, vales, titulos] = await Promise.all([
    qualityApi.buscarVendas(chave, { ...f, situacao: 'A' }),
    qualityApi.buscarVendas(chave, { ...f, situacao: 'C' }).catch(() => []),
    qualityApi.buscarVendaItens(chave, { ...f, situacao: 'A' }).catch(() => []),
    qualityApi.buscarCartoes(chave, f).catch(() => []),
    qualityApi.buscarCaixas(chave, f).catch(() => []),
    qualityApi.buscarCaixasApresentados(chave, f).catch(() => []),
    qualityApi.buscarVendaFormaPagamento(chave, f).catch(() => []),
    qualityApi.buscarAbastecimentos(chave, f).catch(() => []),
    qualityApi.buscarProdutos(chave).catch(() => []),
    qualityApi.buscarGrupos(chave).catch(() => []),
    qualityApi.buscarBicos(chave).catch(() => []),
    qualityApi.buscarAdministradoras(chave).catch(() => []),
    qualityApi.buscarFuncionarios(chave).catch(() => []),
    // sobra/falta por funcionário: caixas individuais (não consolidado) e vales (consolidado)
    qualityApi.buscarCaixasIndividuais(chave, f).catch(() => null),
    qualityApi.buscarValesFuncionario(chave, f).catch(() => null),
    // notas a prazo do dia (por cliente) — todas, já convertidas em fatura ou não
    qualityApi.buscarTitulosReceber(chave, { ...f, convertido: null }).catch(() => null),
  ]);
  return {
    tipo: 'webposto', data, vendas: vendas || [], canceladas: canceladas || [], itens: itens || [],
    cartoes: cartoes || [], caixas: (caixas || []).filter(c => String(c.empresaCodigo ?? cliente.empresa_codigo) === String(cliente.empresa_codigo)),
    // a API ignora empresaCodigo no CAIXA_APRESENTADO
    apresentados: (apresentados || []).filter(a => String(a.empresaCodigo) === String(cliente.empresa_codigo)),
    formas: formas || [], abastecimentos: abastecimentos || [], produtos: produtos || [], grupos: grupos || [],
    bicos: bicos || [], adms: adms || [],
    funcionarios: funcionarios || [], individuais, vales,
    titulos: titulos === null ? null
      : (titulos || []).filter(x => String(x.dataMovimento || '').slice(0, 10) === data
        && (x.empresaCodigo == null || String(x.empresaCodigo) === String(cliente.empresa_codigo))),
  };
}

async function carregarAutosystem(cliente, data) {
  const redeId = cliente.as_rede_id;
  const emp = [cliente.empresa_codigo];
  const categorias = await autosystemService.listarContasCategorizadasRede(redeId).catch(() => []);
  const sobras = categorias.filter(c => c.categoria === 'sobra_caixa').map(c => String(c.codigo));
  const cartoes = categorias.filter(c => c.categoria === 'cartao_pix').map(c => String(c.codigo));
  const [vendas, receb, grupos, contas, bombas, outras] = await Promise.all([
    autosystemService.buscarVendasAutosystem(redeId, emp, { data_de: data, data_ate: data }),
    autosystemService.buscarRecebimentosAutosystem(redeId, emp,
      { data_de: data, data_ate: data, contas_creditar_extras: sobras, contas_debitar_todas: cartoes }),
    autosystemService.listarGruposProdutoRede(redeId).catch(() => []),
    autosystemService.buscarContasAutosystem(redeId).catch(() => []),
    autosystemService.buscarBombasAutosystem(redeId, emp, { data_de: data, data_ate: data }).catch(() => null),
    // entradas no caixa que não são venda (conta_creditar fora de 4.1, sem sobra)
    autosystemService.buscarOutrasEntradasAutosystem(redeId, emp, { data_de: data, data_ate: data, contas_creditar_excluir: sobras }).catch(() => []),
  ]);
  return {
    tipo: 'autosystem', data, vendas: vendas || [], receb: receb || [], categorias,
    grupos: grupos || [], contas: contas || [], afericoes: bombas?.afericoes || [], outras: outras || [],
  };
}

// ─── Montar (cálculo para o dia ou um turno) ─────────────────
export function montar(bruto, turno = null) {
  if (!bruto) return null;
  return bruto.tipo === 'autosystem' ? montarAutosystem(bruto, turno) : montarWebposto(bruto, turno);
}

function montarWebposto(b, turno) {
  const caixaId = (x) => (x == null ? null : Number(x));
  const turnos = [...b.caixas]
    .sort((x, y) => String(x.abertura || '').localeCompare(String(y.abertura || '')))
    .map(c => ({ codigo: String(c.caixaCodigo), rotulo: c.turno || `Caixa ${c.caixaCodigo}`, aberto: !c.fechado,
      abertura: c.abertura, fechamento: c.fechamento }));
  const t = turno ? turnos.find(x => x.codigo === String(turno)) : null;
  const noTurno = (cx) => !t || caixaId(cx) === Number(t.codigo);

  const vendas = b.vendas.filter(v => v.cancelada !== 'S' && noTurno(v.caixaCodigo));
  const vendaIds = new Set(vendas.map(v => v.vendaCodigo ?? v.codigo));
  const caixaDaVenda = new Map(b.vendas.map(v => [v.vendaCodigo ?? v.codigo, caixaId(v.caixaCodigo)]));

  // Vendas por categoria e produto (totalVenda já é líquido de desconto; + acréscimo)
  const prodMap = new Map(b.produtos.map(p => [p.produtoCodigo ?? p.codigo, p]));
  const grpMap = new Map(b.grupos.map(g => [g.grupoCodigo ?? g.codigo, g]));
  const cats = new Map(CATEGORIAS.map(([k, l]) => [k, { chave: k, rotulo: l, valor: 0, qtd: 0, produtos: new Map() }]));
  let acrescimos = 0, descontos = 0;
  b.itens.forEach(it => {
    if (!vendaIds.has(it.vendaCodigo)) return;
    const cat = cats.get(classificarItem(it, prodMap, grpMap)) || cats.get('outros');
    const valor = num(it.totalVenda) + num(it.totalAcrescimo);
    acrescimos += num(it.totalAcrescimo);
    descontos += num(it.totalDesconto);
    cat.valor += valor;
    cat.qtd += num(it.quantidade);
    const p = prodMap.get(it.produtoCodigo);
    const pr = cat.produtos.get(it.produtoCodigo) || { nome: p?.nome || `Produto ${it.produtoCodigo}`, qtd: 0, valor: 0, unidade: p?.unidadeVenda || '' };
    pr.qtd += num(it.quantidade); pr.valor += valor;
    cat.produtos.set(it.produtoCodigo, pr);
  });
  const categorias = [...cats.values()].filter(c => Math.abs(c.valor) > 0.004)
    .map(c => ({ ...c, produtos: [...c.produtos.values()].sort((x, y) => y.valor - x.valor) }));

  // Formas de recebimento
  const formas = new Map();
  const somar = (chave, rotulo, tipo, valor) => {
    const g = formas.get(chave) || { chave, rotulo, tipo, valor: 0 };
    g.valor += num(valor);
    formas.set(chave, g);
  };
  const nomeAdm = new Map(b.adms.map(a => [Number(a.administradoraCodigo ?? a.codigo), a.descricao || a.nome]));
  b.cartoes.forEach(c => {
    // por turno: o cartão vai para o caixa da venda; lançado à mão (sem venda) só no dia todo
    if (t) { const cx = caixaDaVenda.get(c.vendaCodigo); if (cx == null || cx !== Number(t.codigo)) return; }
    const adm = Number(c.administradoraCodigo);
    somar(`adm:${adm}`, c.adiministradoraDescricao || c.administradoraDescricao || nomeAdm.get(adm) || `Administradora ${adm}`, 'cartao', c.valor);
  });
  const fechados = new Set(b.caixas.filter(c => c.fechado).map(c => caixaId(c.caixaCodigo)));
  const comApurado = new Set();
  b.apresentados.forEach(a => {
    const cx = caixaId(a.caixaCodigo);
    if (!fechados.has(cx) || !noTurno(cx)) return;
    comApurado.add(cx);
    CAMPOS_CAIXA.forEach(([campo, rotulo, tipo, lido]) => {
      const v = num(a[lido || `${campo}Apurado`]);
      if (v) somar(`caixa:${campo}`, rotulo, tipo, v);
    });
  });
  // caixa ainda aberto: formas da venda (sem as de administradora, que vêm do CARTAO)
  b.formas.forEach(fp => {
    if (!vendaIds.has(fp.vendaCodigo)) return;
    if (comApurado.has(caixaDaVenda.get(fp.vendaCodigo))) return;
    if (fp.administradoraCodigo != null) return;
    const tipo = classificarForma(fp.nomeFormaPagamento);
    const nome = String(fp.nomeFormaPagamento || 'Outros');
    if (tipo === 'dinheiro') somar('caixa:dinheiro', 'Dinheiro', 'dinheiro', fp.valorPagamento);
    else if (tipo === 'a_prazo') somar('caixa:notaPrazo', 'Nota a prazo', 'a_prazo', fp.valorPagamento);
    else somar(`forma:${nome.toUpperCase()}`, nome, tipo, fp.valorPagamento);
  });

  // Vendas canceladas (Webposto não tem devolução)
  const canceladas = b.canceladas.filter(v => noTurno(v.caixaCodigo))
    .map(v => ({ descricao: v.notaNumero ? `Venda nº ${v.notaNumero}` : `Venda ${v.vendaCodigo ?? v.codigo}`,
      hora: horaDe(v.dataHora || v.dataVenda), valor: num(v.totalVenda) }))
    .sort((x, y) => x.hora.localeCompare(y.hora));

  // Aferições: sem caixa no registro → turno pela janela abertura–fechamento
  const bicoMap = new Map(b.bicos.map(x => [x.bicoCodigo ?? x.codigo, x]));
  const dentro = (dh) => {
    if (!t) return true;
    const ts = Date.parse(dh); if (Number.isNaN(ts)) return false;
    const ini = Date.parse(t.abertura); const fim = t.fechamento ? Date.parse(t.fechamento) : Infinity;
    return (Number.isNaN(ini) || ts >= ini) && ts <= fim;
  };
  const afericoes = b.abastecimentos.filter(a => a?.afericao === true && dentro(a.dataHoraAbastecimento))
    .map(a => {
      const bico = bicoMap.get(a.codigoBico);
      const prod = prodMap.get(a.codigoProduto ?? bico?.codigoProduto ?? bico?.produtoCodigo);
      return { produto: prod?.nome || 'Combustível', bico: bico?.numero ?? bico?.bicoNumero ?? bico?.bico ?? a.codigoBico,
        litros: num(a.quantidade ?? a.litros), valor: num(a.valorTotal ?? a.valor), hora: horaDe(a.dataHoraAbastecimento) };
    })
    .sort((x, y) => x.hora.localeCompare(y.hora));

  const totalVendas = soma(categorias, c => c.valor);
  const recebimentos = ordenarFormas([...formas.values()]);
  // Diferença do CAIXA como no Webposto (Fechamento de Caixa): apresentado −
  // apurado de cada caixa (campo CAIXA.diferenca) = sobra (+) / falta (−).
  const caixasEscopo = b.caixas.filter(c => noTurno(c.caixaCodigo));
  // O APURADO do Webposto não é só venda: inclui o fundo de caixa (troco do
  // início do turno) e outros movimentos do caixa. Composição p/ a tela.
  const fechadosEscopo = caixasEscopo.filter(c => c.fechado);
  const apuradoCaixa = fechadosEscopo.length ? soma(fechadosEscopo, c => c.apurado) : null;
  const fundoCaixa = soma(b.apresentados.filter(a => noTurno(a.caixaCodigo) && fechados.has(caixaId(a.caixaCodigo))), a => a.fundoCxDebApurado);
  const vendasFechados = soma(categorias, c => c.valor); // vendas do escopo
  // Outras entradas (Webposto): fundo de caixa + o resto do apurado que não é venda
  const outrosMov = apuradoCaixa == null ? 0 : apuradoCaixa - vendasFechados - fundoCaixa;
  const outrasItens = [
    { chave: 'fundo', rotulo: 'Fundo de caixa (troco)', valor: fundoCaixa, nota: 'troco do início do turno' },
    // Investigado (22/11): fica todo no DINHEIRO — dinheiro apurado − dinheiro das
    // vendas (cartão/PIX/prazo batem). Troco/arredondamento ou movimento manual;
    // a API não detalha (o campo VENDA.troco vem zerado).
    { chave: 'ajuste_dinheiro', rotulo: 'Ajuste no dinheiro do caixa', valor: outrosMov, nota: 'dinheiro apurado − dinheiro das vendas (troco, arredondamento ou lançamento manual)' },
  ].filter(i => Math.abs(i.valor) >= 0.005);
  const totalOutras = soma(outrasItens, i => i.valor);

  // Sobras e faltas por funcionário (caixas fechados do escopo). Caixa consolidado:
  // o Webposto zera a diferença e lança a de cada um como vale — os vales mandam.
  // Senão, caixas individuais; o que não fechar com CAIXA.diferenca fica com quem
  // abriu o caixa (o responsável).
  const nomesFunc = new Map((b.funcionarios || []).map(x => [Number(x.funcionarioCodigo ?? x.codigo), x.nome]));
  const valesPorCaixa = difPorVale(b.vales || []);
  const indPorCaixa = difPorFuncionario(b.individuais || []);
  const sf = novoSobraFalta();
  const lancarFunc = (cod, v, rot) => {
    const k = cod == null || cod === '' ? null : Number(cod);
    sf.lancar(k == null ? 'sem' : `f:${k}`, k == null ? 'Sem funcionário' : (nomesFunc.get(k) || `Funcionário #${k}`), v, rot);
  };
  let semDetalhe = 0;
  fechadosEscopo.forEach(c => {
    const cx = Number(c.caixaCodigo);
    const rot = c.turno || `Caixa ${cx}`;
    const porVale = valesPorCaixa.get(cx);
    if (porVale) { porVale.forEach(d => lancarFunc(d.func, d.dif, rot)); return; }
    const det = indPorCaixa.get(cx) || [];
    det.forEach(d => lancarFunc(d.func, d.dif, rot));
    const resto = num(c.diferenca) - soma(det, d => d.dif);
    if (Math.abs(resto) > 0.02) { lancarFunc(c.funcionarioCodigo, resto, rot); semDetalhe += 1; }
  });
  const sobrasFaltas = sf.fechar(
    b.individuais === null && semDetalhe > 0
      ? 'Não foi possível buscar os caixas individuais: a diferença ficou com quem abriu o caixa.'
      : b.vales === null && fechadosEscopo.some(c => c.consolidado)
        ? 'Não foi possível buscar os vales de funcionário: sobras e faltas de caixas consolidados podem não aparecer.'
        : null,
  );

  // Notas a prazo por cliente (TITULO_RECEBER emitido no dia). Por turno: caixa do
  // título ou, sem ele, o caixa da venda; título que não dá para situar fica de fora.
  const pc = novoPrazoPorCliente();
  let foraDoTurno = 0;
  (b.titulos || []).forEach(x => {
    const cx = caixaId(x.caixaCodigo ?? caixaDaVenda.get(x.vendaCodigo));
    if (t && cx == null) { foraDoTurno += 1; return; }
    if (!noTurno(cx)) return;
    const cod = x.clienteCodigo ?? x.codigoCliente;
    const nome = String(x.nomeCliente || x.clienteNome || '').trim();
    pc.lancar(cod != null ? `c:${cod}` : nome ? `n:${nome.toLowerCase()}` : 'sem', nome || (cod != null ? `Cliente ${cod}` : 'Cliente não informado'), num(x.valor));
  });
  const prazoPorCliente = pc.fechar(
    b.titulos === null ? 'Não foi possível buscar as notas a prazo no Webposto.'
      : foraDoTurno > 0 ? `${foraDoTurno} nota(s) sem caixa identificado aparecem só no dia todo.` : null,
  );

  return {
    tipo: 'webposto', sobrasFaltas, prazoPorCliente, turnos, turno: t, porTurnoParcial: false,
    diferencaCaixa: soma(caixasEscopo, c => c.diferenca),
    apuradoCaixa,
    outrasEntradas: { itens: outrasItens, total: totalOutras },
    totalEntradas: totalVendas + totalOutras,
    vendas: { categorias, total: totalVendas },
    acrescimos, descontos,
    recebimentos, totalRecebido: soma(recebimentos, f => f.valor),
    devolucoes: { titulo: 'Vendas canceladas', itens: canceladas, total: soma(canceladas, c => c.valor), qtd: canceladas.length },
    afericoes: { itens: afericoes, litros: soma(afericoes, a => a.litros), valor: soma(afericoes, a => a.valor), temValor: true },
    avisos: [
      ...(t?.aberto || (!t && turnos.some(x => x.aberto)) ? ['Há caixa ainda aberto: os valores podem mudar até o fechamento.'] : []),
      ...(t ? ['Cartões lançados manualmente (sem venda) aparecem só no dia todo.'] : []),
    ],
  };
}

function montarAutosystem(b, turno) {
  const catGrupo = new Map(b.grupos.filter(g => g.grid != null).map(g => [Number(g.grid), g.categoria]));
  const catConta = new Map(b.categorias.map(c => [String(c.codigo), c]));
  const nomeConta = new Map(b.contas.map(c => [String(c.codigo), c.nome || c.descricao]));

  const turnos = [...new Set(b.receb.map(r => r.turno).filter(x => x != null && x !== ''))]
    .sort((x, y) => String(x).localeCompare(String(y), 'pt-BR', { numeric: true }))
    .map(x => ({ codigo: String(x), rotulo: /^\d+$/.test(String(x)) ? `${x}º turno` : String(x), aberto: false }));
  const t = turno ? turnos.find(x => x.codigo === String(turno)) : null;

  // Vendas (o Autosystem não separa vendas por turno → sempre o dia todo)
  const cats = new Map(CATEGORIAS.map(([k, l]) => [k, { chave: k, rotulo: l, valor: 0, qtd: 0, produtos: new Map() }]));
  let acrescimos = 0, descontos = 0, semCategoria = 0;
  const devol = new Map();
  b.vendas.forEach(v => {
    const valor = num(v.valor);
    const gc = v.grupo_produto_codigo != null ? Number(v.grupo_produto_codigo) : null;
    const cat0 = gc != null ? catGrupo.get(gc) : null;
    if (!cat0) semCategoria += 1;
    const cat = cats.get(cat0) || cats.get('outros');
    cat.valor += valor;
    cat.qtd += num(v.quantidade);
    const pr = cat.produtos.get(v.produto_codigo) || { nome: v.produto_nome || `Produto ${v.produto_codigo}`, qtd: 0, valor: 0, unidade: '' };
    pr.qtd += num(v.quantidade); pr.valor += valor;
    cat.produtos.set(v.produto_codigo, pr);
    // ajuste: valor_desconto > 0 acréscimo, < 0 desconto (devolução estorna)
    const vd = num(v.valor_desconto);
    const orig = v.devolucao ? -vd : vd;
    if (orig > 0) acrescimos += vd; else if (orig < 0) descontos -= vd;
    if (v.devolucao) {
      const d = devol.get(v.produto_codigo) || { descricao: v.produto_nome || `Produto ${v.produto_codigo}`, hora: horaDe(v.hora), qtd: 0, valor: 0 };
      d.qtd += Math.abs(num(v.quantidade)); d.valor += Math.abs(valor);
      devol.set(v.produto_codigo, d);
    }
  });
  const categorias = [...cats.values()].filter(c => Math.abs(c.valor) > 0.004)
    .map(c => ({ ...c, produtos: [...c.produtos.values()].sort((x, y) => y.valor - x.valor) }));

  // Recebimentos por conta (por turno quando escolhido); sobra/falta à parte,
  // atribuída por funcionário como no Relatório geral: contas SEPARADAS de sobra e
  // falta → a pessoa do lançamento; senão o RESPONSÁVEL do PDV/turno; sem ele, quem lançou.
  const formas = new Map();
  let sobra = 0, falta = 0;
  const catsConta = new Set(b.categorias.map(c => c.categoria));
  const contasSeparadas = catsConta.has('sobra_caixa') && catsConta.has('falta_caixa');
  const sf = novoSobraFalta();
  const pc = novoPrazoPorCliente(); // a prazo: a pessoa do lançamento (movto.pessoa) é o cliente
  const lancarFunc = (r, v) => {
    const [id, nome] = contasSeparadas && r.pessoa_id != null ? [r.pessoa_id, r.pessoa_nome]
      : (r.responsavel_pessoa_id != null || r.responsavel_nome) ? [r.responsavel_pessoa_id, r.responsavel_nome]
        : [r.usuario_pessoa_id, r.usuario_nome || r.usuario];
    const n = String(nome || '').trim();
    const chave = id != null && id !== '' ? `p:${id}` : n ? `n:${n.toLowerCase()}` : 'sem';
    const rot = r.turno != null && r.turno !== '' ? (/^\d+$/.test(String(r.turno)) ? `${r.turno}º turno` : String(r.turno)) : null;
    sf.lancar(chave, n || 'Sem identificação', v, rot);
  };
  b.receb.forEach(r => {
    if (t && String(r.turno) !== t.codigo) return;
    const valor = num(r.valor);
    if (catConta.get(String(r.conta_creditar))?.categoria === 'sobra_caixa') { sobra += valor; lancarFunc(r, Math.abs(valor)); return; }
    const cod = String(r.modo_recebimento || 'sem-conta');
    const cat = catConta.get(cod);
    if (cat?.categoria === 'sobra_caixa') { sobra += valor; lancarFunc(r, Math.abs(valor)); return; }
    if (cat?.categoria === 'falta_caixa') { falta += valor; lancarFunc(r, -Math.abs(valor)); return; }
    const tipo = cat?.categoria === 'cartao_pix' ? 'cartao' : (cat?.categoria || 'outros');
    if (tipo === 'a_prazo') {
      const nome = String(r.pessoa_nome || '').trim();
      pc.lancar(r.pessoa_id != null ? `p:${r.pessoa_id}` : nome ? `n:${nome.toLowerCase()}` : 'sem', nome || 'Cliente não informado', valor);
    }
    const g = formas.get(cod) || { chave: `conta:${cod}`, rotulo: cat?.nome || nomeConta.get(cod) || `Conta ${cod}`, tipo, valor: 0 };
    g.valor += valor;
    formas.set(cod, g);
  });

  // Outras entradas (não-venda) por conta creditada — dia todo (sem turno)
  const porConta = new Map();
  (b.outras || []).forEach(e => {
    const cod = String(e.conta_creditar || 'sem-conta');
    const g = porConta.get(cod) || { chave: `conta:${cod}`, rotulo: nomeConta.get(cod) || catConta.get(cod)?.nome || `Conta ${cod}`, valor: 0, nota: null };
    g.valor += num(e.valor);
    porConta.set(cod, g);
  });
  const outrasItensAS = [...porConta.values()].filter(i => Math.abs(i.valor) >= 0.005).sort((x, y) => y.valor - x.valor);
  const outrasAS = { itens: outrasItensAS, total: soma(outrasItensAS, i => i.valor) };

  const afericoes = b.afericoes
    .map(a => ({ produto: a.produto_nome || `Produto ${a.produto_codigo}`, bico: a.bico, litros: num(a.quantidade), valor: 0, hora: horaDe(a.hora) }))
    .sort((x, y) => x.hora.localeCompare(y.hora));
  const devolucoes = [...devol.values()].sort((x, y) => y.valor - x.valor);
  const recebimentos = ordenarFormas([...formas.values()]);

  return {
    tipo: 'autosystem', turnos, turno: t, porTurnoParcial: !!t,
    sobrasFaltas: sf.fechar(),
    prazoPorCliente: pc.fechar(),
    // equivalente no Autosystem: sobra − falta de caixa
    diferencaCaixa: sobra - falta,
    apuradoCaixa: null,
    outrasEntradas: outrasAS,
    totalEntradas: soma(categorias, c => c.valor) + outrasAS.total,
    vendas: { categorias, total: soma(categorias, c => c.valor) },
    acrescimos, descontos,
    recebimentos, totalRecebido: soma(recebimentos, f => f.valor),
    sobra, falta,
    devolucoes: { titulo: 'Devoluções', itens: devolucoes, total: soma(devolucoes, d => d.valor), qtd: devolucoes.length },
    afericoes: { itens: afericoes, litros: soma(afericoes, a => a.litros), valor: 0, temValor: false },
    avisos: [
      ...(t ? ['No Autosystem as vendas não são separadas por turno: elas mostram o dia todo; só os recebimentos são do turno.'] : []),
      ...(semCategoria > 0 ? [`${semCategoria} item(ns) de produtos sem categoria definida entraram em "Outros".`] : []),
    ],
  };
}
