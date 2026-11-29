// Chat de IA da DRE (só admin).
// A conversa acontece em cima da DRE JÁ MONTADA na tela: o snapshot dos
// números apurados (árvore da máscara mês a mês, com o mesmo mês do ano
// anterior, AV% sobre a receita bruta, resultado por empresa, contas não
// mapeadas) vai no system prompt (cacheado), e a IA tem ferramentas
// executadas aqui no navegador — nada de nova consulta ao ERP:
//   - buscar_lancamentos:  lupa nos lançamentos das contas (filtro/ordem/limite)
//   - evolucao_linhas:     série mês a mês de contas/grupos (AH, AV, variação m/m)
//   - dre_da_empresa:      refaz a DRE de UMA empresa da rede (com ano anterior)
//   - comparar_empresas:   linhas da DRE lado a lado por empresa (período ou mês)
//   - gerar_relatorio:     .xlsx ou .pdf; tabelas de `fonte` (números exatos da
//                          DRE, sem a IA redigitar) ou de `tabela` (calculadas por ela).
//
// O contexto (montado em RelatorioDRE) traz `dreDaEmpresa(codigo, anterior)`,
// que devolve a árvore acumulada de uma empresa com os meses como colunas.

import { perguntarComFerramentas, round } from './iaSharedHelpers';
import { resolverRelatorioChat } from '../utils/fluxoCaixa/relatorioChat';

const MAX_ITERACOES = 10;     // voltas de ferramenta por pergunta
const LIMITE_LANC_PADRAO = 50;
const LIMITE_LANC_MAX = 300;
const LIMITE_LANC_RELATORIO = 5000;
const MAX_LINHAS_EVOLUCAO = 25;

const r2 = (v) => round(Number(v) || 0, 2);
const pct = (v) => (v == null || !Number.isFinite(v) ? null : round(v, 1));
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const porMes = (valores, meses) => Object.fromEntries(meses.map(m => [m.label, r2(valores?.[m.key])]));
const algumValor = (vals, meses) => meses.some(m => Math.abs(vals?.[m.key] || 0) > 0.005);
const varPct = (atual, anterior) => (!anterior ? null : ((atual - anterior) / Math.abs(anterior)) * 100);
const isCalc = (n) => n.tipo === 'subtotal' || n.tipo === 'resultado';
// Vendas Autosystem: na árvore por empresa o id leva "-emp-" (construirTreeEmpresa);
// normaliza p/ casar com a árvore consolidada.
const chaveLinha = (id) => String(id ?? '').replace('-emp-', '-');

// ─── Árvore da máscara → linhas planas ──────────────────────────────────
// Cada linha: { id, nivel, tipo: 'grupo'|'subtotal'|'resultado'|'conta'|'vendas',
//   nome, codigo?, grupo?, valoresPorMes, total, valoresAnt, totalAnt, qtdLancamentos? }
// Subtotal/resultado: acumulado das raízes anteriores (como na tela) — o ano
// anterior deles é recalculado aqui (a árvore da tela não traz AH de calculados).
// `anteriorPorId` (opcional): Map id → { valoresPorMes, totalPeriodo } de uma
// árvore do ano anterior montada à parte (DRE por empresa).
export function achatarDre(nodes = [], meses = [], { incluirContas = true, incluirZeradas = false, anteriorPorId = null } = {}) {
  const out = [];
  const antDe = (node) => {
    if (anteriorPorId) {
      const a = anteriorPorId.get(node.id);
      return { valoresAnt: a?.valoresPorMes || {}, totalAnt: a?.totalPeriodo || 0 };
    }
    return { valoresAnt: node.valoresAnt || {}, totalAnt: node.totalAnt || 0 };
  };
  const temAlgo = (n, ant) => Math.abs(n.totalPeriodo || 0) > 0.005 || algumValor(n.valoresPorMes, meses)
    || Math.abs(ant.totalAnt || 0) > 0.005 || algumValor(ant.valoresAnt, meses);

  const visitar = (node, nivel, caminho) => {
    const ant = antDe(node);
    if (!incluirZeradas && !temAlgo(node, ant)) return;
    const nome = node.nome || node.descricao || '—';
    out.push({ id: node.id, nivel, tipo: 'grupo', nome, valoresPorMes: node.valoresPorMes || {}, total: node.totalPeriodo || 0, ...ant });
    const cam = caminho ? `${caminho} › ${nome}` : nome;
    if (incluirContas) {
      (node.contas || []).forEach(c => {
        const antC = antDe(c);
        if (!incluirZeradas && !temAlgo(c, antC)) return;
        out.push({
          id: c.id, nivel: nivel + 1, tipo: c.isVendas ? 'vendas' : 'conta',
          nome: c.descricao || String(c.codigo || '—'), codigo: c.codigo || undefined, grupo: cam,
          valoresPorMes: c.valoresPorMes || {}, total: c.totalPeriodo || 0, ...antC,
          qtdLancamentos: c.isVendas ? undefined : (c.lancamentos || []).length,
        });
      });
    }
    (node.children || []).forEach(ch => visitar(ch, nivel + 1, cam));
  };

  // Raízes: acumulado do ano anterior p/ subtotal/resultado
  const acumAnt = Object.fromEntries(meses.map(m => [m.key, 0]));
  let acumAntTotal = 0;
  nodes.forEach(n => {
    if (isCalc(n)) {
      out.push({
        id: n.id, nivel: 0, tipo: n.tipo, nome: n.nome || '—',
        valoresPorMes: n.valoresPorMes || {}, total: n.totalPeriodo || 0,
        valoresAnt: { ...acumAnt }, totalAnt: acumAntTotal,
      });
      return;
    }
    const ant = antDe(n);
    meses.forEach(m => { acumAnt[m.key] += Number(ant.valoresAnt?.[m.key] || 0); });
    acumAntTotal += Number(ant.totalAnt || 0);
    visitar(n, 0, '');
  });
  return out;
}

// Base do AV% = |primeira raiz não calculada| (receita bruta), por mês e total.
function baseAv(nodes = [], meses = []) {
  const r = nodes.find(n => !isCalc(n));
  const base = Object.fromEntries(meses.map(m => [m.key, Math.abs(r?.valoresPorMes?.[m.key] || 0)]));
  base.total = Math.abs(r?.totalPeriodo || 0);
  const baseAnt = Object.fromEntries(meses.map(m => [m.key, Math.abs(r?.valoresAnt?.[m.key] || 0)]));
  baseAnt.total = Math.abs(r?.totalAnt || 0);
  return { base, baseAnt, nome: r?.nome || 'Receita bruta' };
}

const indexarPorId = (nodes) => {
  const m = new Map();
  const visitar = (n) => {
    m.set(n.id, n);
    (n.contas || []).forEach(c => m.set(c.id, c));
    (n.children || []).forEach(visitar);
  };
  nodes.forEach(visitar);
  return m;
};

// ─── DRE de uma empresa (modo rede) — memo por empresa ──────────────────
function dreDaEmpresa(ctx, empresaCodigo) {
  const cod = String(empresaCodigo ?? '').trim();
  if (!ctx.modoRede || typeof ctx.dreDaEmpresa !== 'function') throw new Error('Só disponível no modo rede.');
  if (!(ctx.empresas || []).some(e => String(e.codigo) === cod)) throw new Error(`Empresa ${cod} não faz parte da seleção (${(ctx.empresas || []).map(e => e.codigo).join(', ')}).`);
  ctx._cacheEmpresa = ctx._cacheEmpresa || new Map();
  if (!ctx._cacheEmpresa.has(cod)) {
    const atual = ctx.dreDaEmpresa(cod, false);
    const anterior = ctx.dreDaEmpresa(cod, true);
    ctx._cacheEmpresa.set(cod, { atual, anteriorPorId: indexarPorId(anterior), anterior });
  }
  return ctx._cacheEmpresa.get(cod);
}

function linhasDaEmpresa(ctx, cod, { incluirContas = true } = {}) {
  const d = dreDaEmpresa(ctx, cod);
  const linhas = achatarDre(d.atual, ctx.meses, { incluirContas, anteriorPorId: d.anteriorPorId });
  // base AV da empresa (ano anterior vem da árvore anterior)
  const r = d.atual.find(n => !isCalc(n));
  const rAnt = r ? d.anteriorPorId.get(r.id) : null;
  const base = Object.fromEntries(ctx.meses.map(m => [m.key, Math.abs(r?.valoresPorMes?.[m.key] || 0)]));
  base.total = Math.abs(r?.totalPeriodo || 0);
  const baseAnt = Object.fromEntries(ctx.meses.map(m => [m.key, Math.abs(rAnt?.valoresPorMes?.[m.key] || 0)]));
  baseAnt.total = Math.abs(rAnt?.totalPeriodo || 0);
  return { linhas, base, baseAnt };
}

const nomeEmpresa = (ctx, cod) => (ctx.empresas || []).find(e => String(e.codigo) === String(cod))?.nome || `Empresa ${cod}`;

// Linha → formato compacto p/ a IA
function linhaParaIa(l, meses, base) {
  const temAnt = Math.abs(l.totalAnt || 0) > 0.005 || algumValor(l.valoresAnt, meses);
  return {
    nivel: l.nivel, tipo: l.tipo, nome: l.nome, codigo: l.codigo, grupo: l.grupo,
    por_mes: porMes(l.valoresPorMes, meses), total: r2(l.total),
    av_pct: base?.total ? pct((l.total / base.total) * 100) : undefined,
    ano_anterior: temAnt ? { por_mes: porMes(l.valoresAnt, meses), total: r2(l.totalAnt) } : undefined,
    ah_pct: temAnt ? pct(varPct(l.total, l.totalAnt)) : undefined,
    qtd_lancamentos: l.qtdLancamentos || undefined,
  };
}

// ─── Snapshot dos dados apurados (vai no system prompt) ────────────────
export function montarSnapshotDre(ctx) {
  const { meses = [] } = ctx;
  const linhas = achatarDre(ctx.dre, meses, { incluirContas: true });
  const { base, baseAnt, nome } = baseAv(ctx.dre, meses);
  return {
    cabecalho: {
      titulo: ctx.titulo,
      modo: ctx.modoRede ? 'rede consolidada' : 'empresa',
      erp: ctx.erp,
      empresas: (ctx.empresas || []).map(e => ({ codigo: e.codigo, nome: e.nome, cnpj: e.cnpj || undefined })),
      mascara: ctx.mascaraNome,
      periodo: ctx.periodoLabel,
      meses: meses.map(m => m.label),
      ano_anterior: 'Cada mês é comparado com o MESMO mês do ano anterior (campo ano_anterior / ah_pct).',
      filtros: ctx.filtros,
      meses_com_falha_na_busca: ctx.mesesComFalha?.length ? ctx.mesesComFalha : undefined,
    },
    base_av: { linha: nome, por_mes: porMes(base, meses), total: r2(base.total), ano_anterior_total: r2(baseAnt.total) },
    dre_por_mes: linhas.map(l => linhaParaIa(l, meses, base)),
    resultado_final_periodo: r2(ctx.totalGeral),
    resultado_por_empresa: ctx.resultadoPorEmpresa ? {
      observacao: 'Resultado (última linha de resultado da máscara) de cada empresa no período inteiro.',
      empresas: ctx.resultadoPorEmpresa.empresas.map(p => ({
        empresa_codigo: p.empresaCodigo, nome: p._isRede ? 'Rede (lançamentos sem empresa)' : nomeEmpresa(ctx, p.empresaCodigo),
        resultado: r2(p.total), participacao_pct: pct(p.participacao),
      })),
      total: r2(ctx.resultadoPorEmpresa.totalConsolidado),
    } : null,
    contas_nao_mapeadas: ctx.contasNaoMapeadas?.length ? {
      observacao: 'Contas com movimento no período que NÃO estão mapeadas em nenhum grupo da máscara — ficam FORA da DRE.',
      quantidade: ctx.contasNaoMapeadas.length,
      total: r2(ctx.contasNaoMapeadas.reduce((s, c) => s + (c.totalPeriodo || 0), 0)),
      maiores: ctx.contasNaoMapeadas.slice(0, 40).map(c => ({ codigo: c.codigo, nome: c.descricao, total: r2(c.totalPeriodo), por_mes: porMes(c.valoresPorMes, meses) })),
    } : null,
  };
}

// ─── Lançamentos ────────────────────────────────────────────────────────
function indexarContas(ctx, incluirNaoMapeadas) {
  const contas = [];
  const visitar = (node, caminho) => {
    const nome = node.nome || '—';
    const cam = caminho ? `${caminho} › ${nome}` : nome;
    (node.contas || []).forEach(c => { if (!c.isVendas) contas.push({ conta: c, grupo: cam }); });
    (node.children || []).forEach(ch => visitar(ch, cam));
  };
  (ctx.dre || []).forEach(n => { if (!isCalc(n)) visitar(n, ''); });
  if (incluirNaoMapeadas) (ctx.contasNaoMapeadas || []).forEach(c => contas.push({ conta: c, grupo: 'Não mapeada (fora da DRE)' }));
  return contas;
}

export function filtrarLancamentos(ctx, filtros = {}, limiteMax = LIMITE_LANC_MAX) {
  const meses = ctx.meses || [];
  const mesKey = filtros.mes ? meses.find(m => norm(m.label) === norm(filtros.mes) || m.key === filtros.mes)?.key : null;
  if (filtros.mes && !mesKey) throw new Error(`Mês "${filtros.mes}" não está no período (${meses.map(m => m.label).join(', ')}).`);
  const labelMes = new Map(meses.map(m => [m.key, m.label]));
  const txt = filtros.texto ? norm(filtros.texto) : '';
  const grp = filtros.grupo ? norm(filtros.grupo) : '';
  const vmin = Number(filtros.valor_minimo) || 0;

  const achados = [];
  indexarContas(ctx, !!filtros.incluir_nao_mapeadas).forEach(({ conta, grupo }) => {
    if (filtros.conta_codigo && String(conta.codigo).trim() !== String(filtros.conta_codigo).trim()) return;
    if (grp && !norm(grupo).includes(grp)) return;
    const nomeConta = conta.descricao || String(conta.codigo);
    (conta.lancamentos || []).forEach(l => {
      if (mesKey && l.mesKey !== mesKey) return;
      if (filtros.empresa_codigo && String(l.empresaCodigo ?? '') !== String(filtros.empresa_codigo).trim()) return;
      const valor = (Number(l.valor) || 0) * (l.sinal || 1);
      if (filtros.natureza === 'receita' && valor <= 0) return;
      if (filtros.natureza === 'despesa' && valor >= 0) return;
      if (vmin && Math.abs(valor) < vmin) return;
      if (txt && !norm(`${l.descricao} ${nomeConta}`).includes(txt)) return;
      achados.push({
        data: l.data || '', mes: labelMes.get(l.mesKey) || l.mesKey || '',
        empresa: l.empresaCodigo != null && l.empresaCodigo !== '' ? nomeEmpresa(ctx, l.empresaCodigo) : '',
        empresa_codigo: l.empresaCodigo ?? undefined,
        conta: nomeConta, conta_codigo: conta.codigo, grupo,
        descricao: l.descricao || '', valor: r2(valor),
      });
    });
  });
  if (filtros.ordenar === 'data') achados.sort((a, b) => String(a.data).localeCompare(String(b.data)));
  else achados.sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor));
  const limite = Math.min(Math.max(1, Number(filtros.limite) || LIMITE_LANC_PADRAO), limiteMax);
  return {
    quantidade_total: achados.length,
    soma_total: r2(achados.reduce((s, x) => s + x.valor, 0)),
    devolvidos: Math.min(limite, achados.length),
    lancamentos: achados.slice(0, limite),
  };
}

// ─── Evolução de linhas (comparação temporal) ───────────────────────────
function evolucaoLinhas(ctx, { linhas: consultas = [], empresa_codigo } = {}) {
  const meses = ctx.meses || [];
  if (!Array.isArray(consultas) || !consultas.length) throw new Error('Informe ao menos uma linha (código da conta ou trecho do nome).');
  const { linhas, base, baseAnt } = empresa_codigo
    ? linhasDaEmpresa(ctx, empresa_codigo)
    : { linhas: achatarDre(ctx.dre, meses, { incluirContas: true, incluirZeradas: true }), ...baseAv(ctx.dre, meses) };

  const escolhidas = [];
  const semMatch = [];
  consultas.forEach(q => {
    const nq = norm(q);
    const achou = linhas.filter(l => (l.codigo && String(l.codigo).trim() === String(q).trim()) || norm(l.nome) === nq);
    const lista = achou.length ? achou : linhas.filter(l => norm(l.nome).includes(nq));
    if (!lista.length) semMatch.push(q);
    lista.forEach(l => { if (!escolhidas.includes(l)) escolhidas.push(l); });
  });
  const cortadas = escolhidas.length > MAX_LINHAS_EVOLUCAO;
  return {
    empresa: empresa_codigo ? nomeEmpresa(ctx, empresa_codigo) : undefined,
    nao_encontradas: semMatch.length ? semMatch : undefined,
    observacao: cortadas ? `Muitas linhas bateram (${escolhidas.length}); mostrando ${MAX_LINHAS_EVOLUCAO}. Seja mais específico.` : undefined,
    linhas: escolhidas.slice(0, MAX_LINHAS_EVOLUCAO).map(l => ({
      nome: l.nome, tipo: l.tipo, codigo: l.codigo, grupo: l.grupo,
      meses: meses.map((m, i) => {
        const v = l.valoresPorMes?.[m.key] || 0;
        const va = l.valoresAnt?.[m.key] || 0;
        const vPrev = i > 0 ? (l.valoresPorMes?.[meses[i - 1].key] || 0) : null;
        return {
          mes: m.label, valor: r2(v), ano_anterior: r2(va),
          ah_pct: pct(varPct(v, va)),
          var_mes_anterior_pct: vPrev == null ? null : pct(varPct(v, vPrev)),
          av_pct: base[m.key] ? pct((v / base[m.key]) * 100) : null,
          av_ano_anterior_pct: baseAnt[m.key] ? pct((va / baseAnt[m.key]) * 100) : null,
        };
      }),
      total: r2(l.total), total_ano_anterior: r2(l.totalAnt), ah_total_pct: pct(varPct(l.total, l.totalAnt)),
      av_total_pct: base.total ? pct((l.total / base.total) * 100) : null,
    })),
  };
}

// ─── Comparar empresas (linhas × empresas) ──────────────────────────────
function compararEmpresas(ctx, { mes, incluir_contas = false } = {}) {
  if (!ctx.modoRede) throw new Error('Só disponível no modo rede.');
  const meses = ctx.meses || [];
  const mesObj = mes ? meses.find(m => norm(m.label) === norm(mes) || m.key === mes) : null;
  if (mes && !mesObj) throw new Error(`Mês "${mes}" não está no período (${meses.map(m => m.label).join(', ')}).`);
  const valorDe = (l) => (mesObj ? (l.valoresPorMes?.[mesObj.key] || 0) : l.total);
  const empresas = (ctx.empresas || []).map(e => {
    const { linhas, base } = linhasDaEmpresa(ctx, e.codigo, { incluirContas: incluir_contas });
    return { e, porId: new Map(linhas.map(l => [chaveLinha(l.id), l])), base: mesObj ? base[mesObj.key] : base.total };
  });
  // Ordem = a da DRE consolidada (mesmas linhas da máscara)
  const ordem = achatarDre(ctx.dre, meses, { incluirContas: incluir_contas });
  return {
    escopo: mesObj ? mesObj.label : `período inteiro (${ctx.periodoLabel})`,
    empresas: empresas.map(x => ({ codigo: x.e.codigo, nome: x.e.nome })),
    linhas: ordem.map(l => ({
      nome: l.nome, tipo: l.tipo, codigo: l.codigo, nivel: l.nivel,
      consolidado: r2(valorDe(l)),
      por_empresa: Object.fromEntries(empresas.map(x => {
        const le = x.porId.get(chaveLinha(l.id));
        const v = le ? valorDe(le) : 0;
        return [x.e.nome, { valor: r2(v), av_pct: x.base ? pct((v / x.base) * 100) : null }];
      })),
    })),
  };
}

// ─── Ferramentas ────────────────────────────────────────────────────────
const FILTROS_LANC = {
  conta_codigo: { type: 'string', description: 'Código da conta (campo "codigo" das linhas tipo conta).' },
  grupo: { type: 'string', description: 'Trecho do nome do grupo da máscara (ex.: "Despesas administrativas"). Sem diferenciar maiúsculas.' },
  mes: { type: 'string', description: 'Rótulo do mês, exatamente como em cabecalho.meses (ex.: "Out/26").' },
  empresa_codigo: { type: 'string', description: 'Código da empresa (modo rede).' },
  texto: { type: 'string', description: 'Trecho procurado na descrição do lançamento (documento, fornecedor, histórico) ou no nome da conta.' },
  natureza: { type: 'string', enum: ['receita', 'despesa'], description: 'Só valores positivos (receita) ou negativos (custo/despesa).' },
  valor_minimo: { type: 'number', description: 'Valor absoluto mínimo em R$.' },
  incluir_nao_mapeadas: { type: 'boolean', description: 'Inclui também os lançamentos das contas não mapeadas (fora da DRE).' },
  ordenar: { type: 'string', enum: ['maior_valor', 'data'], description: 'Padrão: maior_valor.' },
  limite: { type: 'integer', description: `Máximo de lançamentos (padrão ${LIMITE_LANC_PADRAO}, máx. ${LIMITE_LANC_MAX}).` },
};

const COLUNA_SCHEMA = {
  type: 'object',
  properties: {
    titulo: { type: 'string' },
    formato: { type: 'string', enum: ['texto', 'moeda', 'numero', 'percentual', 'data'], description: 'percentual = número já em % (12.5 → 12,5%).' },
  },
  required: ['titulo'],
};

const LINHAS_SCHEMA = {
  type: 'array', items: { type: 'string' },
  description: 'Linhas da DRE: código da conta ou nome/trecho do nome do grupo, subtotal, resultado ou conta (ex.: ["Receita operacional bruta", "CMV", "Lucro bruto", "3.01.002"]).',
};

export const FERRAMENTAS_DRE = [
  {
    name: 'buscar_lancamentos',
    description: 'Busca lançamentos individuais das contas da DRE no período atual (data, empresa, conta, grupo, descrição, valor com sinal: + receita, − custo/despesa). Use para explicar de onde vem um valor, maiores despesas, fornecedores, lançamentos atípicos ou duplicados. As linhas de vendas/custo de mercadoria (tipo "vendas") são agregadas e NÃO têm lançamentos. Devolve também a quantidade e a soma de tudo que bateu no filtro.',
    input_schema: { type: 'object', properties: FILTROS_LANC },
  },
  {
    name: 'evolucao_linhas',
    description: 'Série mês a mês de uma ou mais linhas da DRE (contas, grupos, subtotais, resultado): valor, mesmo mês do ano anterior, AH% (vs ano anterior), variação % sobre o mês anterior, AV% (sobre a receita bruta do mês) e totais. Use para comparações temporais e tendências. Com empresa_codigo (modo rede), usa a DRE daquela empresa.',
    input_schema: {
      type: 'object',
      properties: { linhas: LINHAS_SCHEMA, empresa_codigo: { type: 'string' } },
      required: ['linhas'],
    },
  },
  {
    name: 'dre_da_empresa',
    description: 'Só no modo rede: a DRE (mesma máscara) de UMA empresa da rede, mês a mês, com contas, ano anterior, AV% e AH%.',
    input_schema: {
      type: 'object',
      properties: {
        empresa_codigo: { type: 'string', description: 'Código da empresa (cabecalho.empresas[].codigo).' },
        incluir_contas: { type: 'boolean', description: 'Padrão true.' },
      },
      required: ['empresa_codigo'],
    },
  },
  {
    name: 'comparar_empresas',
    description: 'Só no modo rede: as linhas da DRE lado a lado por empresa (valor e AV% de cada uma) no período inteiro ou em um mês. Use para ranking de margem, despesas por unidade, qual empresa puxa o resultado etc.',
    input_schema: {
      type: 'object',
      properties: {
        mes: { type: 'string', description: 'Rótulo do mês (opcional; sem ele = período inteiro).' },
        incluir_contas: { type: 'boolean', description: 'Padrão false (só grupos, subtotais e resultados).' },
      },
    },
  },
  {
    name: 'gerar_relatorio',
    description: 'Gera um arquivo para o usuário baixar: planilha Excel (xlsx) ou PDF. O relatório é uma lista de seções; cada seção pode ter um texto (Markdown simples: parágrafos, listas com "-", **negrito**) e/ou uma tabela. Para tabelas com números da DRE USE `fonte` (o sistema preenche com os valores exatos); use `tabela` (colunas + linhas) só para tabelas que você mesmo calculou ou resumiu. Fontes: "dre" (máscara mês a mês; incluir_contas, incluir_ano_anterior, empresa_codigo opcional p/ a DRE de uma empresa), "dre_por_empresa" (linhas × empresas; mes opcional, incluir_contas), "evolucao_linhas" (linhas, empresa_codigo opcional: série com ano anterior, AH% e AV%), "lancamentos" (mesmos filtros de buscar_lancamentos em `filtros`; limite máx. 5000), "resultado_por_empresa", "contas_nao_mapeadas".',
    input_schema: {
      type: 'object',
      properties: {
        formato: { type: 'string', enum: ['xlsx', 'pdf'] },
        titulo: { type: 'string' },
        subtitulo: { type: 'string', description: 'Ex.: empresa/rede e período.' },
        nome_arquivo: { type: 'string', description: 'Sem extensão.' },
        secoes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              titulo: { type: 'string' },
              texto: { type: 'string' },
              fonte: {
                type: 'object',
                properties: {
                  tipo: { type: 'string', enum: ['dre', 'dre_por_empresa', 'evolucao_linhas', 'lancamentos', 'resultado_por_empresa', 'contas_nao_mapeadas'] },
                  incluir_contas: { type: 'boolean' },
                  incluir_ano_anterior: { type: 'boolean' },
                  empresa_codigo: { type: 'string' },
                  mes: { type: 'string' },
                  linhas: LINHAS_SCHEMA,
                  filtros: { type: 'object', properties: FILTROS_LANC },
                },
                required: ['tipo'],
              },
              tabela: {
                type: 'object',
                properties: {
                  colunas: { type: 'array', items: COLUNA_SCHEMA },
                  linhas: { type: 'array', items: { type: 'array', items: { type: ['string', 'number', 'null'] } } },
                },
                required: ['colunas', 'linhas'],
              },
            },
            required: ['titulo'],
          },
        },
      },
      required: ['formato', 'titulo', 'secoes'],
    },
  },
];

function executarFerramenta(ctx, nome, input) {
  if (nome === 'buscar_lancamentos') return filtrarLancamentos(ctx, input);
  if (nome === 'evolucao_linhas') return evolucaoLinhas(ctx, input);
  if (nome === 'dre_da_empresa') {
    const { linhas, base } = linhasDaEmpresa(ctx, input.empresa_codigo, { incluirContas: input.incluir_contas !== false });
    const resultados = linhas.filter(l => l.tipo === 'resultado');
    return {
      empresa: nomeEmpresa(ctx, input.empresa_codigo),
      resultado_final_periodo: r2(resultados[resultados.length - 1]?.total),
      dre_por_mes: linhas.map(l => linhaParaIa(l, ctx.meses, base)),
    };
  }
  if (nome === 'comparar_empresas') return compararEmpresas(ctx, input);
  throw new Error(`Ferramenta desconhecida: ${nome}`);
}

// ─── Relatório: resolve as fontes em tabelas concretas ─────────────────
const colsMeses = (meses, comAnt) => [
  ...meses.flatMap(m => [{ titulo: m.label, formato: 'moeda' }, ...(comAnt ? [{ titulo: `${m.label} ano ant.`, formato: 'moeda' }] : [])]),
  { titulo: 'Total', formato: 'moeda' },
  ...(comAnt ? [{ titulo: 'Total ano ant.', formato: 'moeda' }, { titulo: 'AH %', formato: 'percentual' }] : []),
  { titulo: 'AV %', formato: 'percentual' },
];

function tabelaDre(linhas, meses, base, comAnt) {
  return {
    colunas: [{ titulo: 'Linha', formato: 'texto' }, ...colsMeses(meses, comAnt)],
    linhas: linhas.map(l => [
      `${'   '.repeat(l.nivel)}${l.nome}`,
      ...meses.flatMap(m => [r2(l.valoresPorMes?.[m.key]), ...(comAnt ? [r2(l.valoresAnt?.[m.key])] : [])]),
      r2(l.total),
      ...(comAnt ? [r2(l.totalAnt), pct(varPct(l.total, l.totalAnt))] : []),
      base.total ? pct((l.total / base.total) * 100) : null,
    ]),
    estilos: linhas.map(l => (l.tipo === 'vendas' ? 'conta' : l.tipo)),
  };
}

function tabelaDaFonte(ctx, fonte) {
  const meses = ctx.meses || [];
  const incluirContas = fonte.incluir_contas !== false;
  switch (fonte.tipo) {
    case 'dre': {
      if (fonte.empresa_codigo) {
        const { linhas, base } = linhasDaEmpresa(ctx, fonte.empresa_codigo, { incluirContas });
        return tabelaDre(linhas, meses, base, !!fonte.incluir_ano_anterior);
      }
      return tabelaDre(achatarDre(ctx.dre, meses, { incluirContas }), meses, baseAv(ctx.dre, meses).base, !!fonte.incluir_ano_anterior);
    }
    case 'dre_por_empresa': {
      const r = compararEmpresas(ctx, { mes: fonte.mes, incluir_contas: !!fonte.incluir_contas });
      const nomes = r.empresas.map(e => e.nome);
      return {
        colunas: [{ titulo: `Linha (${r.escopo})`, formato: 'texto' }, ...nomes.map(n => ({ titulo: n, formato: 'moeda' })), { titulo: 'Consolidado', formato: 'moeda' }],
        linhas: r.linhas.map(l => [`${'   '.repeat(l.nivel)}${l.nome}`, ...nomes.map(n => l.por_empresa[n]?.valor ?? 0), l.consolidado]),
        estilos: r.linhas.map(l => (l.tipo === 'vendas' ? 'conta' : l.tipo)),
      };
    }
    case 'evolucao_linhas': {
      const r = evolucaoLinhas(ctx, { linhas: fonte.linhas, empresa_codigo: fonte.empresa_codigo });
      if (!r.linhas.length) throw new Error(`Nenhuma linha encontrada para: ${(fonte.linhas || []).join(', ')}.`);
      const linhas = [];
      const estilos = [];
      r.linhas.forEach(l => {
        l.meses.forEach(m => { linhas.push([l.nome, m.mes, m.valor, m.ano_anterior, m.ah_pct, m.var_mes_anterior_pct, m.av_pct]); estilos.push('conta'); });
        linhas.push([l.nome, 'Total', l.total, l.total_ano_anterior, l.ah_total_pct, null, l.av_total_pct]); estilos.push('subtotal');
      });
      return {
        colunas: [{ titulo: 'Linha', formato: 'texto' }, { titulo: 'Mês', formato: 'texto' }, { titulo: 'Valor', formato: 'moeda' },
          { titulo: 'Ano anterior', formato: 'moeda' }, { titulo: 'AH %', formato: 'percentual' }, { titulo: 'Var. mês ant. %', formato: 'percentual' }, { titulo: 'AV %', formato: 'percentual' }],
        linhas, estilos,
      };
    }
    case 'lancamentos': {
      const r = filtrarLancamentos(ctx, { limite: LIMITE_LANC_RELATORIO, ...(fonte.filtros || {}) }, LIMITE_LANC_RELATORIO);
      const comEmp = ctx.modoRede;
      return {
        colunas: [
          { titulo: 'Data', formato: 'data' }, ...(comEmp ? [{ titulo: 'Empresa', formato: 'texto' }] : []),
          { titulo: 'Grupo', formato: 'texto' }, { titulo: 'Conta', formato: 'texto' },
          { titulo: 'Descrição', formato: 'texto' }, { titulo: 'Valor', formato: 'moeda' },
        ],
        linhas: [
          ...r.lancamentos.map(l => [l.data, ...(comEmp ? [l.empresa] : []), l.grupo, l.conta, l.descricao, l.valor]),
          ['Total', ...(comEmp ? [''] : []), '', '', `${r.quantidade_total} lançamento(s)${r.devolvidos < r.quantidade_total ? ` — mostrando ${r.devolvidos}` : ''}`, r.soma_total],
        ],
        estilos: [...r.lancamentos.map(() => 'conta'), 'resultado'],
      };
    }
    case 'resultado_por_empresa': {
      const rpe = ctx.resultadoPorEmpresa;
      if (!rpe) throw new Error('Resultado por empresa só existe no modo rede.');
      return {
        colunas: [{ titulo: 'Empresa', formato: 'texto' }, { titulo: 'Resultado', formato: 'moeda' }, { titulo: 'Participação %', formato: 'percentual' }],
        linhas: [
          ...rpe.empresas.map(p => [p._isRede ? 'Rede (sem empresa)' : nomeEmpresa(ctx, p.empresaCodigo), r2(p.total), pct(p.participacao)]),
          ['Consolidado', r2(rpe.totalConsolidado), 100],
        ],
        estilos: [...rpe.empresas.map(() => 'conta'), 'resultado'],
      };
    }
    case 'contas_nao_mapeadas': {
      const cs = ctx.contasNaoMapeadas || [];
      return {
        colunas: [{ titulo: 'Código', formato: 'texto' }, { titulo: 'Conta', formato: 'texto' }, ...meses.map(m => ({ titulo: m.label, formato: 'moeda' })), { titulo: 'Total', formato: 'moeda' }],
        linhas: [...cs.map(c => [String(c.codigo), c.descricao, ...meses.map(m => r2(c.valoresPorMes?.[m.key])), r2(c.totalPeriodo)]),
          ['', 'Total', ...meses.map(m => r2(cs.reduce((s, c) => s + (c.valoresPorMes?.[m.key] || 0), 0))), r2(cs.reduce((s, c) => s + (c.totalPeriodo || 0), 0))]],
        estilos: [...cs.map(() => 'conta'), 'resultado'],
      };
    }
    default:
      throw new Error(`Fonte desconhecida: ${fonte.tipo}`);
  }
}

export function resolverRelatorio(ctx, spec = {}) {
  return resolverRelatorioChat(spec, {
    tabelaDaFonte: (fonte) => tabelaDaFonte(ctx, fonte),
    tituloPadrao: 'Relatório da DRE', subtituloPadrao: ctx.titulo || '', periodo: ctx.periodoLabel || '', rodape: 'DRE Gerencial',
  });
}

// ─── Prompt ─────────────────────────────────────────────────────────────
const SYSTEM_CHAT = `Você é o assistente de DRE da CCI, um BPO contábil/financeiro de redes de postos de combustíveis e lojas de conveniência. Você conversa, dentro da tela de DRE Gerencial, com a equipe interna da CCI (consultores e analistas) sobre a DRE que acabou de ser montada na tela.

OS DADOS (JSON na próxima seção do sistema):
- cabecalho: empresa ou rede, empresas incluídas, ERP, máscara, período, meses e filtros usados na montagem.
- base_av: a linha usada como base do AV% (a primeira linha da máscara, normalmente a Receita Operacional Bruta).
- dre_por_mes: as linhas da máscara na ordem da tela. tipo "grupo" = grupo da máscara; "conta" = conta do plano gerencial mapeada no grupo (campo grupo = caminho); "vendas" = vendas ou custo das mercadorias vendidas agregados por categoria (combustível, conveniência, automotivos…), sem lançamentos individuais; "subtotal" e "resultado" = acumulado das linhas anteriores (ex.: Receita Líquida, Lucro Bruto, EBITDA, Resultado Líquido). Receitas são positivas; deduções, custos e despesas são negativos. por_mes é indexado pelo rótulo do mês; ano_anterior traz os mesmos meses um ano antes; ah_pct = variação do total contra o ano anterior; av_pct = participação do total sobre a base_av.
- resultado_final_periodo: a última linha de resultado da máscara (o que fecha a DRE).
- resultado_por_empresa: só no modo rede, o resultado de cada empresa no período.
- contas_nao_mapeadas: contas com movimento que ficaram fora da DRE (não mapeadas na máscara) — podem explicar números que "faltam".

FERRAMENTAS:
- evolucao_linhas: para comparações temporais de qualquer conta/grupo/subtotal (mês a mês, ano anterior, AH%, variação sobre o mês anterior, AV%). Prefira ela a fazer as contas de cabeça.
- buscar_lancamentos: para detalhar um valor até o lançamento (maiores despesas, fornecedor, mês, conta, empresa).
- dre_da_empresa e comparar_empresas: no modo rede, a DRE de uma empresa e o comparativo entre empresas (valor e AV% de cada uma).
- gerar_relatorio: quando pedirem planilha, Excel, xlsx, PDF ou "relatório para baixar". Para tabelas com números da DRE use \`fonte\` — o sistema preenche os valores exatos; use \`tabela\` só para tabelas que você calculou. Quando pedirem análise, coloque o texto da análise em seções com \`texto\`. Se o formato não foi dito, escolha PDF para leitura e xlsx para dados. Depois de gerado, responda em uma ou duas frases dizendo o que há no arquivo (o botão de download aparece sozinho no chat).

REGRAS:
- Use SOMENTE os dados e o que as ferramentas devolverem. Não invente valores, contas, datas nem fatos. Quando inferir uma causa, diga que é provável e qual número a sustenta.
- Margens: margem bruta = Lucro Bruto (ou Receita − CMV) ÷ Receita; margem líquida = resultado ÷ receita. Diga qual linha usou. Os dados NÃO têm volume (litros/unidades) nem preço médio — se a pergunta depender disso, diga que não está na DRE.
- Os percentuais de variação (ah_pct, var_mes_anterior_pct) seguem a tela: (atual − anterior) ÷ |anterior|. Em linhas negativas (deduções, custos, despesas) um percentual NEGATIVO significa que o gasto AUMENTOU — ao escrever, diga "a despesa subiu X%" em vez de repetir o sinal.
- Ao comparar períodos, diferencie variação contra o mês anterior e contra o mesmo mês do ano anterior (AH). Se o ano anterior estiver zerado, diga que não há base de comparação (provavelmente sem dados naquele período).
- Se a pergunta exigir algo que não está nos dados (outro período, outra máscara, outra empresa), diga o que falta e como obter: ajustar os filtros na tela e clicar em "Montar DRE" de novo.
- Responda em português do Brasil, direto ao ponto, em Markdown simples: parágrafos curtos, listas com "-", **negrito** e títulos com "##". O chat NÃO mostra tabelas Markdown — use listas; para tabelas grandes, ofereça gerar um relatório.
- Valores no formato brasileiro (R$ 1.234,56), percentuais com uma casa (12,3%) e meses como nos rótulos (ex.: Out/26).
- Pense como consultor de posto: margem de combustível x conveniência, peso do CMV, taxas de cartão, folha e encargos, energia, manutenção, impostos sobre vendas, despesas financeiras, retiradas, sazonalidade e despesas não recorrentes — só o que os dados sustentarem.`;

export function montarSystem(snapshot) {
  return [
    { type: 'text', text: SYSTEM_CHAT },
    { type: 'text', text: `DADOS DA DRE MONTADA:\n${JSON.stringify(snapshot)}` },
  ];
}

// ─── Loop de uma pergunta ───────────────────────────────────────────────
// `historico`: mensagens da API (mutado: recebe os turnos novos).
// eventos: onTexto(delta), onFerramenta({ nome, input }), onRelatorio(relatorio)
export async function perguntar({ ctx, system, historico, signal, onTexto, onFerramenta, onRelatorio }) {
  return perguntarComFerramentas({
    system, historico, tools: FERRAMENTAS_DRE, signal, onTexto, onFerramenta,
    maxIteracoes: MAX_ITERACOES,
    executar: (nome, input) => {
      if (nome === 'gerar_relatorio') {
        const rel = resolverRelatorio(ctx, input);
        onRelatorio?.(rel);
        return `Relatório "${rel.titulo}" gerado em ${rel.formato.toUpperCase()} com ${rel.secoes.length} seção(ões) e ${rel.totalLinhas} linha(s) de tabela. O botão de download já está no chat.`;
      }
      return JSON.stringify(executarFerramenta(ctx, nome, input));
    },
  });
}
