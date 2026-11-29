// Chat de IA do Fluxo de Caixa (só admin).
// A conversa acontece em cima do fluxo JÁ MONTADO na tela: o snapshot dos
// números apurados (árvore da máscara mês a mês, sem classificação,
// conciliação, composição do saldo, resultado por empresa, pontos de atenção)
// vai no system prompt (cacheado), e a IA tem 3 ferramentas executadas aqui
// no navegador — nada de nova consulta ao ERP:
//   - buscar_lancamentos: lança a lupa nos lançamentos (filtro/ordem/limite)
//   - fluxo_da_empresa:   refaz a árvore só de uma empresa da rede
//   - gerar_relatorio:    monta um .xlsx ou .pdf; as tabelas de dados vêm de
//                         `fonte` (números exatos do fluxo, sem a IA redigitar)
//                         ou de `linhas` (tabelas que a IA calculou).

import { conversarClaudeAPI, round } from './iaSharedHelpers';
import { montarFluxo } from '../utils/fluxoCaixa/motor';

const MAX_ITERACOES = 8;      // voltas de ferramenta por pergunta
const LIMITE_LANC_PADRAO = 50;
const LIMITE_LANC_MAX = 300;

const r2 = (v) => round(Number(v) || 0, 2);
const porMes = (valores, meses) => Object.fromEntries(meses.map(m => [m.label, r2(valores?.[m.key])]));
const temValor = (n, meses) => Math.abs(n.totalPeriodo || 0) > 0.005 || meses.some(m => Math.abs(n.valoresPorMes?.[m.key] || 0) > 0.005);

// ─── Árvore da máscara → linhas planas (pra IA e pros relatórios) ───────
// Cada linha: { nivel, tipo: 'grupo'|'subtotal'|'resultado'|'conta', nome, codigo?, valoresPorMes, total, grupo? }
export function achatarArvore(nodes = [], meses = [], { incluirContas = true, incluirZeradas = false } = {}) {
  const out = [];
  const visitar = (node, nivel, caminho) => {
    const tipo = node.tipo === 'subtotal' || node.tipo === 'resultado' ? node.tipo : 'grupo';
    if (tipo === 'grupo' && !incluirZeradas && !temValor(node, meses)) return;
    const nome = node.nome || node.descricao || '—';
    out.push({ nivel, tipo, nome, valoresPorMes: node.valoresPorMes || {}, total: node.totalPeriodo || 0 });
    if (tipo !== 'grupo') return;
    const cam = caminho ? `${caminho} › ${nome}` : nome;
    if (incluirContas) {
      (node.contas || []).forEach(c => {
        if (!incluirZeradas && !temValor(c, meses)) return;
        out.push({
          nivel: nivel + 1, tipo: 'conta', nome: c.descricao || String(c.codigo), codigo: c.codigo,
          valoresPorMes: c.valoresPorMes || {}, total: c.totalPeriodo || 0, grupo: cam,
          qtdLancamentos: (c.lancamentos || []).length,
        });
      });
    }
    (node.children || []).forEach(ch => visitar(ch, nivel + 1, cam));
  };
  nodes.forEach(n => visitar(n, 0, ''));
  return out;
}

// Todas as contas (com lançamentos) da árvore + sem classificação, com o caminho do grupo.
function indexarContas(ctx) {
  const contas = [];
  const visitar = (node, caminho) => {
    const nome = node.nome || '—';
    const cam = caminho ? `${caminho} › ${nome}` : nome;
    (node.contas || []).forEach(c => contas.push({ conta: c, grupo: cam }));
    (node.children || []).forEach(ch => visitar(ch, cam));
  };
  (ctx.fluxoComCalculos || []).forEach(n => { if (n.tipo !== 'subtotal' && n.tipo !== 'resultado') visitar(n, ''); });
  (ctx.semClassificacao?.contas || []).forEach(c => contas.push({ conta: c, grupo: 'Sem classificação' }));
  return contas;
}

// ─── Transferências entre empresas (utils/fluxoCaixa/intercompany) ──────
// Pares = saída de uma empresa casada com a entrada de outra (mesmo valor, até
// 3 dias). Soltas = movimento com indício de transferência entre empresas e SEM
// contrapartida encontrada — é o que impede a "anulação" no consolidado.
function nomeEmpresaCtx(ctx, cod) {
  const e = (ctx.empresas || []).find(x => String(x.empresa_codigo) === String(cod));
  return e?.nome || `Empresa ${cod}`;
}

function soltasIntercompany(ctx, filtros = {}) {
  const ic = ctx.intercompany;
  if (!ic) return [];
  const txt = filtros.texto ? norm(filtros.texto) : '';
  return ic.soltas
    .filter(s => !filtros.empresa_codigo || String(s.empresaCodigo) === String(filtros.empresa_codigo).trim())
    .filter(s => !filtros.direcao || (filtros.direcao === 'entrada' ? s.sinal > 0 : s.sinal < 0))
    .filter(s => !txt || norm(`${s.descricao} ${s.pessoa || ''}`).includes(txt))
    .map(s => ({
      data: s.data, empresa: nomeEmpresaCtx(ctx, s.empresaCodigo), empresa_codigo: s.empresaCodigo,
      direcao: s.sinal > 0 ? 'entrada' : 'saida', valor: r2(s.valor * s.sinal),
      descricao: s.descricao, pessoa: s.pessoa || '', indicio: s.indicio || '',
      situacao: s.situacao === 'sem_contrapartida' ? 'sem contrapartida na rede' : 'contrapartida não verificada',
    }))
    .sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor));
}

function paresIntercompany(ctx) {
  return (ctx.intercompany?.pares || []).map(p => ({
    nivel: p.nivel, valor: r2(p.valor), dias_entre: p.diasEntre,
    origem: nomeEmpresaCtx(ctx, p.empresaOrigem), destino: nomeEmpresaCtx(ctx, p.empresaDestino),
    data_saida: p.saida.data, data_entrada: p.entrada.data,
    descricao_saida: p.saida.descricao, descricao_entrada: p.entrada.descricao,
  }));
}

function resumoIntercompany(ctx) {
  const ic = ctx.intercompany;
  if (!ctx.modoRede || !ic) return null;
  const soltas = soltasIntercompany(ctx);
  // Por empresa: quanto cada uma tem de entrada/saída solta (líquido ≠ 0 = não anula)
  const porEmpresa = {};
  soltas.forEach(s => {
    const pe = porEmpresa[s.empresa] || (porEmpresa[s.empresa] = { empresa: s.empresa, entradas_soltas: 0, saidas_soltas: 0, qtd: 0 });
    if (s.valor > 0) pe.entradas_soltas += s.valor; else pe.saidas_soltas += s.valor;
    pe.qtd += 1;
  });
  return {
    como_funciona: 'Casamento automático: saída de uma empresa × entrada de OUTRA, mesmo valor (até 1 centavo), até 3 dias, e ao menos uma ponta com indício (conta de transferência cadastrada, pessoa/histórico citando outra empresa da rede ou histórico de transferência). Pares "comprovado"/"provavel" são eliminados do consolidado quando a opção está ligada; pontas soltas NUNCA são eliminadas, então seguem no fluxo e impedem a anulação.',
    eliminacao_ligada: !!ctx.eliminarIntercompany,
    resumo: {
      pares: ic.resumo.pares, comprovados: ic.resumo.comprovados, provaveis: ic.resumo.provaveis, valor_pares: r2(ic.resumo.valorPares),
      soltas: ic.resumo.soltas, valor_soltas_entradas: r2(ic.resumo.valorSoltasEntradas), valor_soltas_saidas: r2(ic.resumo.valorSoltasSaidas),
      liquido_soltas: r2(ic.resumo.valorSoltasEntradas - ic.resumo.valorSoltasSaidas),
    },
    soltas_por_empresa: Object.values(porEmpresa).map(p => ({ ...p, entradas_soltas: r2(p.entradas_soltas), saidas_soltas: r2(p.saidas_soltas), liquido: r2(p.entradas_soltas + p.saidas_soltas) })),
    maiores_soltas: soltas.slice(0, 25),
    observacao: soltas.length > 25 ? `Há ${soltas.length} pontas soltas; use a ferramenta transferencias_entre_empresas para ver todas.` : undefined,
  };
}

// ─── Snapshot dos dados apurados (vai no system prompt) ────────────────
export function montarSnapshotFluxo(ctx) {
  const { meses = [] } = ctx;
  const linhas = achatarArvore(ctx.fluxoComCalculos, meses, { incluirContas: true });
  const sc = ctx.semClassificacao;
  return {
    cabecalho: {
      titulo: ctx.titulo,
      modo: ctx.modoRede ? 'rede consolidada' : 'empresa',
      erp: ctx.erp,
      empresas: (ctx.empresas || []).map(e => ({ codigo: e.empresa_codigo, nome: e.nome, cnpj: e.cnpj || undefined })),
      mascara: ctx.mascaraNome,
      periodo: ctx.periodoLabel,
      meses: meses.map(m => m.label),
      filtros: ctx.filtros,
    },
    fluxo_por_mes: linhas.map(l => ({
      nivel: l.nivel, tipo: l.tipo, nome: l.nome, codigo: l.codigo, grupo: l.tipo === 'conta' ? l.grupo : undefined,
      por_mes: porMes(l.valoresPorMes, meses), total: r2(l.total),
      qtd_lancamentos: l.tipo === 'conta' ? l.qtdLancamentos : undefined,
    })),
    variacao_caixa_total: r2(ctx.totalGeral),
    sem_classificacao: sc && sc.contas?.length ? {
      observacao: 'Fora da Variação de Caixa (não mapeado na máscara).',
      total: r2(sc.totalPeriodo), por_mes: porMes(sc.valoresPorMes, meses),
      contas: sc.contas.slice(0, 40).map(c => ({
        nome: c.descricao, codigo: c.semPlano ? undefined : c.codigo, motivo: c.motivo || undefined,
        total: r2(c.totalPeriodo), qtd_lancamentos: (c.lancamentos || []).length,
      })),
    } : null,
    conciliacao: ctx.conciliacao || null,
    composicao_saldo: (ctx.composicaoSaldo || []).map(c => ({
      conta: c.contaNome, saldo_inicial: r2(c.saldoInicial), entradas: r2(c.entradas), saidas: r2(c.saidas), saldo_final: r2(c.saldoAtual),
    })),
    resultado_por_empresa: ctx.resultadoPorEmpresa ? ctx.resultadoPorEmpresa.empresas.map(p => ({
      empresa_codigo: p.empresaCodigo, nome: p.empresa?.nome, saldo_inicial: r2(p.saldoInicial), entradas: r2(p.entradas),
      saidas: r2(p.saidas), variacao: r2(p.variacao), saldo_final: r2(p.saldoFinal), participacao_pct: round(p.participacao, 1),
    })) : null,
    transferencias_entre_empresas: resumoIntercompany(ctx),
    pontos_atencao: (ctx.pontosAtencao || []).slice(0, 30).map(p => ({
      nivel: p.nivel, titulo: p.titulo, detalhe: p.detalhe, valor: p.valor != null ? r2(p.valor) : undefined,
    })),
  };
}

// ─── Ferramentas ────────────────────────────────────────────────────────
const FILTROS_LANC = {
  conta_codigo: { type: 'string', description: 'Código da conta gerencial (campo "codigo" das linhas tipo conta).' },
  grupo: { type: 'string', description: 'Trecho do nome do grupo da máscara (ex.: "Fornecedores"). Sem diferenciar maiúsculas.' },
  mes: { type: 'string', description: 'Rótulo do mês, exatamente como em cabecalho.meses (ex.: "Out/26").' },
  empresa_codigo: { type: 'string', description: 'Código da empresa (modo rede).' },
  texto: { type: 'string', description: 'Trecho procurado na descrição, na pessoa (fornecedor/cliente) ou no nome da conta.' },
  direcao: { type: 'string', enum: ['entrada', 'saida'], description: 'Só entradas ou só saídas.' },
  valor_minimo: { type: 'number', description: 'Valor absoluto mínimo em R$.' },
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

export const FERRAMENTAS_FLUXO = [
  {
    name: 'buscar_lancamentos',
    description: 'Busca lançamentos individuais do fluxo montado (data, empresa, conta gerencial, grupo, descrição, pessoa, valor com sinal: + entrada, − saída). Use para explicar de onde vem um valor, achar maiores pagamentos, fornecedores, duplicidades etc. Devolve também a quantidade e a soma de tudo que bateu no filtro (não só dos devolvidos).',
    input_schema: { type: 'object', properties: FILTROS_LANC },
  },
  {
    name: 'fluxo_da_empresa',
    description: 'Só no modo rede: devolve o fluxo (mesma máscara e filtros) de UMA empresa da rede, mês a mês, com as contas. Use para comparar empresas ou explicar o resultado de uma unidade.',
    input_schema: {
      type: 'object',
      properties: { empresa_codigo: { type: 'string', description: 'Código da empresa (cabecalho.empresas[].codigo).' } },
      required: ['empresa_codigo'],
    },
  },
  {
    name: 'transferencias_entre_empresas',
    description: 'Só no modo rede: lista as transferências entre empresas da rede apuradas no fluxo — "soltas" (ponta com indício de transferência entre empresas SEM contrapartida encontrada: é o que não se anula no consolidado) ou "pares" (saída de uma empresa casada com a entrada de outra). Devolve quantidade, soma com sinal e a lista.',
    input_schema: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['soltas', 'pares'] },
        empresa_codigo: { type: 'string' },
        direcao: { type: 'string', enum: ['entrada', 'saida'], description: 'Só para soltas.' },
        texto: { type: 'string', description: 'Trecho na descrição ou pessoa (só para soltas).' },
        limite: { type: 'integer', description: `Padrão ${LIMITE_LANC_PADRAO}, máx. ${LIMITE_LANC_MAX}.` },
      },
      required: ['tipo'],
    },
  },
  {
    name: 'gerar_relatorio',
    description: 'Gera um arquivo para o usuário baixar: planilha Excel (xlsx) ou PDF. O relatório é uma lista de seções; cada seção pode ter um texto (Markdown simples: parágrafos, listas com "-", **negrito**) e/ou uma tabela. Para tabelas com números do fluxo USE `fonte` (o sistema preenche com os valores exatos); use `tabela` (colunas + linhas) só para tabelas que você mesmo calculou ou resumiu. Fontes: "fluxo" (máscara mês a mês; incluir_contas opcional), "fluxo_empresa" (idem, de uma empresa: empresa_codigo), "lancamentos" (aceita os mesmos filtros de buscar_lancamentos em `filtros`; limite máx. 5000), "resultado_por_empresa", "composicao_saldo", "sem_classificacao", "pontos_atencao", "transferencias_soltas" (pontas sem contrapartida; filtros: empresa_codigo, direcao, texto), "transferencias_pares".',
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
                  tipo: { type: 'string', enum: ['fluxo', 'fluxo_empresa', 'lancamentos', 'resultado_por_empresa', 'composicao_saldo', 'sem_classificacao', 'pontos_atencao', 'transferencias_soltas', 'transferencias_pares'] },
                  incluir_contas: { type: 'boolean' },
                  empresa_codigo: { type: 'string' },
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

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// Filtra os lançamentos do fluxo (árvore + sem classificação). Usado pela
// ferramenta e pela fonte "lancamentos" dos relatórios.
export function filtrarLancamentos(ctx, filtros = {}, limiteMax = LIMITE_LANC_MAX) {
  const meses = ctx.meses || [];
  const mesKey = filtros.mes ? meses.find(m => norm(m.label) === norm(filtros.mes) || m.key === filtros.mes)?.key : null;
  if (filtros.mes && !mesKey) throw new Error(`Mês "${filtros.mes}" não está no período (${meses.map(m => m.label).join(', ')}).`);
  const nomeEmp = new Map((ctx.empresas || []).map(e => [String(e.empresa_codigo), e.nome]));
  const labelMes = new Map(meses.map(m => [m.key, m.label]));
  const txt = filtros.texto ? norm(filtros.texto) : '';
  const grp = filtros.grupo ? norm(filtros.grupo) : '';
  const vmin = Number(filtros.valor_minimo) || 0;

  const achados = [];
  indexarContas(ctx).forEach(({ conta, grupo }) => {
    if (filtros.conta_codigo && String(conta.codigo) !== String(filtros.conta_codigo).trim()) return;
    if (grp && !norm(grupo).includes(grp)) return;
    const nomeConta = conta.descricao || String(conta.codigo);
    (conta.lancamentos || []).forEach(l => {
      if (mesKey && l.mesKey !== mesKey) return;
      if (filtros.empresa_codigo && String(l.empresaCodigo ?? '') !== String(filtros.empresa_codigo).trim()) return;
      const valor = (Number(l.valor) || 0) * (l.sinal || 1);
      if (filtros.direcao === 'entrada' && valor <= 0) return;
      if (filtros.direcao === 'saida' && valor >= 0) return;
      if (vmin && Math.abs(valor) < vmin) return;
      if (txt && !norm(`${l.descricao} ${l.pessoaNome || ''} ${nomeConta}`).includes(txt)) return;
      achados.push({
        data: l.data || '', mes: labelMes.get(l.mesKey) || l.mesKey || '',
        empresa: l.empresaCodigo != null ? (nomeEmp.get(String(l.empresaCodigo)) || `Empresa ${l.empresaCodigo}`) : '',
        empresa_codigo: l.empresaCodigo ?? undefined,
        conta: nomeConta, conta_codigo: conta.codigo, grupo,
        descricao: l.descricao || '', pessoa: l.pessoaNome || '', tipo_doc: l.tipoDoc || '',
        valor: r2(valor),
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

// Fluxo de uma empresa só (mesma máscara/filtros) — memo por empresa.
export function fluxoDaEmpresa(ctx, empresaCodigo) {
  const cod = String(empresaCodigo ?? '').trim();
  if (!ctx.modoRede) throw new Error('Só disponível no modo rede.');
  if (!(ctx.empresas || []).some(e => String(e.empresa_codigo) === cod)) throw new Error(`Empresa ${cod} não faz parte da seleção.`);
  ctx._cacheEmpresa = ctx._cacheEmpresa || new Map();
  if (!ctx._cacheEmpresa.has(cod)) {
    const f = ctx.entradaMotor;
    const r = montarFluxo({ ...f, empresaFiltroSet: new Set([cod]) });
    ctx._cacheEmpresa.set(cod, r);
  }
  return ctx._cacheEmpresa.get(cod);
}

function executarFerramenta(ctx, nome, input) {
  if (nome === 'buscar_lancamentos') return filtrarLancamentos(ctx, input);
  if (nome === 'fluxo_da_empresa') {
    const r = fluxoDaEmpresa(ctx, input.empresa_codigo);
    const emp = ctx.empresas.find(e => String(e.empresa_codigo) === String(input.empresa_codigo).trim());
    return {
      empresa: emp?.nome, variacao_caixa_total: r2(r.totalGeral),
      fluxo_por_mes: achatarArvore(r.comCalculos, ctx.meses).map(l => ({
        nivel: l.nivel, tipo: l.tipo, nome: l.nome, codigo: l.codigo, por_mes: porMes(l.valoresPorMes, ctx.meses), total: r2(l.total),
      })),
      sem_classificacao_total: r2(r.semClassificacao?.totalPeriodo),
    };
  }
  if (nome === 'transferencias_entre_empresas') {
    if (!ctx.modoRede || !ctx.intercompany) throw new Error('Só disponível no modo rede.');
    const lista = input.tipo === 'pares' ? paresIntercompany(ctx) : soltasIntercompany(ctx, input);
    const limite = Math.min(Math.max(1, Number(input.limite) || LIMITE_LANC_PADRAO), LIMITE_LANC_MAX);
    const soma = input.tipo === 'pares' ? lista.reduce((s, p) => s + p.valor, 0) : lista.reduce((s, x) => s + x.valor, 0);
    return { quantidade_total: lista.length, soma_total: r2(soma), devolvidos: Math.min(limite, lista.length), itens: lista.slice(0, limite) };
  }
  throw new Error(`Ferramenta desconhecida: ${nome}`);
}

// ─── Relatório: resolve as fontes em tabelas concretas ─────────────────
// Feito na hora da ferramenta (erro volta pra IA corrigir) e guardado pronto;
// o download só renderiza (utils/fluxoCaixa/relatorioChat).
const LIMITE_LANC_RELATORIO = 5000;
const colsMeses = (meses) => [...meses.map(m => ({ titulo: m.label, formato: 'moeda' })), { titulo: 'Total', formato: 'moeda' }];

function tabelaDaArvore(nodes, meses, incluirContas) {
  const linhas = achatarArvore(nodes, meses, { incluirContas });
  return {
    colunas: [{ titulo: 'Linha', formato: 'texto' }, ...colsMeses(meses)],
    linhas: linhas.map(l => [`${'   '.repeat(l.nivel)}${l.nome}`, ...meses.map(m => r2(l.valoresPorMes[m.key])), r2(l.total)]),
    estilos: linhas.map(l => l.tipo),
  };
}

function tabelaDaFonte(ctx, fonte) {
  const meses = ctx.meses || [];
  switch (fonte.tipo) {
    case 'fluxo':
      return tabelaDaArvore(ctx.fluxoComCalculos, meses, fonte.incluir_contas !== false);
    case 'fluxo_empresa':
      return tabelaDaArvore(fluxoDaEmpresa(ctx, fonte.empresa_codigo).comCalculos, meses, fonte.incluir_contas !== false);
    case 'lancamentos': {
      const r = filtrarLancamentos(ctx, { limite: LIMITE_LANC_RELATORIO, ...(fonte.filtros || {}) }, LIMITE_LANC_RELATORIO);
      const comEmp = ctx.modoRede;
      return {
        colunas: [
          { titulo: 'Data', formato: 'data' }, ...(comEmp ? [{ titulo: 'Empresa', formato: 'texto' }] : []),
          { titulo: 'Grupo', formato: 'texto' }, { titulo: 'Conta gerencial', formato: 'texto' },
          { titulo: 'Descrição', formato: 'texto' }, { titulo: 'Pessoa', formato: 'texto' }, { titulo: 'Valor', formato: 'moeda' },
        ],
        linhas: [
          ...r.lancamentos.map(l => [l.data, ...(comEmp ? [l.empresa] : []), l.grupo, l.conta, l.descricao, l.pessoa, l.valor]),
          ['Total', ...(comEmp ? [''] : []), '', '', `${r.quantidade_total} lançamento(s)${r.devolvidos < r.quantidade_total ? ` — mostrando ${r.devolvidos}` : ''}`, '', r.soma_total],
        ],
        estilos: [...r.lancamentos.map(() => 'conta'), 'resultado'],
      };
    }
    case 'resultado_por_empresa': {
      const rpe = ctx.resultadoPorEmpresa;
      if (!rpe) throw new Error('Resultado por empresa só existe no modo rede.');
      return {
        colunas: [{ titulo: 'Empresa', formato: 'texto' }, { titulo: 'Saldo inicial', formato: 'moeda' }, { titulo: 'Entradas', formato: 'moeda' },
          { titulo: 'Saídas', formato: 'moeda' }, { titulo: 'Variação', formato: 'moeda' }, { titulo: 'Saldo final', formato: 'moeda' }, { titulo: 'Part. %', formato: 'percentual' }],
        linhas: [
          ...rpe.empresas.map(p => [p.empresa?.nome || `Empresa ${p.empresaCodigo}`, r2(p.saldoInicial), r2(p.entradas), r2(p.saidas), r2(p.variacao), r2(p.saldoFinal), round(p.participacao, 1)]),
          ['Total', r2(rpe.totalSaldoInicial), r2(rpe.empresas.reduce((s, p) => s + p.entradas, 0)), r2(rpe.empresas.reduce((s, p) => s + p.saidas, 0)), r2(rpe.totalConsolidado), r2(rpe.totalSaldoFinal), null],
        ],
        estilos: [...rpe.empresas.map(() => 'conta'), 'resultado'],
      };
    }
    case 'composicao_saldo': {
      const cs = ctx.composicaoSaldo || [];
      const soma = (k) => r2(cs.reduce((s, c) => s + (Number(c[k]) || 0), 0));
      return {
        colunas: [{ titulo: 'Conta', formato: 'texto' }, { titulo: 'Saldo inicial', formato: 'moeda' }, { titulo: 'Entradas', formato: 'moeda' },
          { titulo: 'Saídas', formato: 'moeda' }, { titulo: 'Saldo final', formato: 'moeda' }],
        linhas: [...cs.map(c => [c.contaNome, r2(c.saldoInicial), r2(c.entradas), r2(c.saidas), r2(c.saldoAtual)]),
          ['Total', soma('saldoInicial'), soma('entradas'), soma('saidas'), soma('saldoAtual')]],
        estilos: [...cs.map(() => 'conta'), 'resultado'],
      };
    }
    case 'sem_classificacao': {
      const sc = ctx.semClassificacao;
      const contas = sc?.contas || [];
      return {
        colunas: [{ titulo: 'Conta / tipo de documento', formato: 'texto' }, { titulo: 'Motivo', formato: 'texto' }, ...colsMeses(meses)],
        linhas: [...contas.map(c => [c.descricao, c.motivo || '', ...meses.map(m => r2(c.valoresPorMes?.[m.key])), r2(c.totalPeriodo)]),
          ['Total', '', ...meses.map(m => r2(sc?.valoresPorMes?.[m.key])), r2(sc?.totalPeriodo)]],
        estilos: [...contas.map(() => 'conta'), 'resultado'],
      };
    }
    case 'pontos_atencao': {
      const pa = ctx.pontosAtencao || [];
      return {
        colunas: [{ titulo: 'Nível', formato: 'texto' }, { titulo: 'Ponto', formato: 'texto' }, { titulo: 'Detalhe', formato: 'texto' }, { titulo: 'Valor', formato: 'moeda' }],
        linhas: pa.map(p => [p.nivel, p.titulo, p.detalhe || '', p.valor != null ? r2(p.valor) : null]),
      };
    }
    case 'transferencias_soltas': {
      if (!ctx.modoRede || !ctx.intercompany) throw new Error('Transferências entre empresas só existem no modo rede.');
      const l = soltasIntercompany(ctx, fonte.filtros || {});
      return {
        colunas: [{ titulo: 'Data', formato: 'data' }, { titulo: 'Empresa', formato: 'texto' }, { titulo: 'Descrição', formato: 'texto' },
          { titulo: 'Pessoa', formato: 'texto' }, { titulo: 'Indício', formato: 'texto' }, { titulo: 'Situação', formato: 'texto' }, { titulo: 'Valor', formato: 'moeda' }],
        linhas: [...l.map(x => [x.data, x.empresa, x.descricao, x.pessoa, x.indicio, x.situacao, x.valor]),
          ['Total líquido', '', `${l.length} ponta(s) sem contrapartida`, '', '', '', r2(l.reduce((s, x) => s + x.valor, 0))]],
        estilos: [...l.map(() => 'conta'), 'resultado'],
      };
    }
    case 'transferencias_pares': {
      if (!ctx.modoRede || !ctx.intercompany) throw new Error('Transferências entre empresas só existem no modo rede.');
      const l = paresIntercompany(ctx);
      return {
        colunas: [{ titulo: 'Nível', formato: 'texto' }, { titulo: 'Saída em', formato: 'data' }, { titulo: 'Origem', formato: 'texto' },
          { titulo: 'Entrada em', formato: 'data' }, { titulo: 'Destino', formato: 'texto' }, { titulo: 'Descrição (saída)', formato: 'texto' }, { titulo: 'Valor', formato: 'moeda' }],
        linhas: [...l.map(p => [p.nivel, p.data_saida, p.origem, p.data_entrada, p.destino, p.descricao_saida, p.valor]),
          ['Total', '', `${l.length} par(es)`, '', '', '', r2(l.reduce((s, p) => s + p.valor, 0))]],
        estilos: [...l.map(() => 'conta'), 'resultado'],
      };
    }
    default:
      throw new Error(`Fonte desconhecida: ${fonte.tipo}`);
  }
}

export function resolverRelatorio(ctx, spec = {}) {
  const formato = spec.formato === 'pdf' ? 'pdf' : spec.formato === 'xlsx' ? 'xlsx' : null;
  if (!formato) throw new Error('formato deve ser "xlsx" ou "pdf".');
  if (!Array.isArray(spec.secoes) || !spec.secoes.length) throw new Error('O relatório precisa de ao menos uma seção.');
  let totalLinhas = 0;
  const secoes = spec.secoes.map((s, i) => {
    let tabela = null;
    if (s.fonte?.tipo) tabela = tabelaDaFonte(ctx, s.fonte);
    else if (s.tabela) {
      const colunas = (s.tabela.colunas || []).map(c => ({ titulo: String(c.titulo ?? ''), formato: c.formato || 'texto' }));
      if (!colunas.length) throw new Error(`Seção ${i + 1}: tabela sem colunas.`);
      const linhas = (s.tabela.linhas || []).map(l => colunas.map((_, j) => (Array.isArray(l) ? l[j] ?? null : null)));
      tabela = { colunas, linhas };
    }
    if (!tabela && !s.texto) throw new Error(`Seção ${i + 1} ("${s.titulo}") está vazia: informe texto, fonte ou tabela.`);
    totalLinhas += tabela?.linhas.length || 0;
    return { titulo: String(s.titulo || `Seção ${i + 1}`), texto: s.texto ? String(s.texto) : '', tabela };
  });
  const titulo = String(spec.titulo || 'Relatório do fluxo de caixa');
  const base = String(spec.nome_arquivo || titulo).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._ -]/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'relatorio-fluxo';
  return {
    id: `rel-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    formato, titulo, subtitulo: String(spec.subtitulo || ctx.titulo || ''), periodo: ctx.periodoLabel || '',
    nomeArquivo: `${base}.${formato}`, secoes, totalLinhas, geradoEm: new Date().toISOString(),
  };
}

// ─── Prompt ─────────────────────────────────────────────────────────────
const SYSTEM_CHAT = `Você é o assistente de Fluxo de Caixa da CCI, um BPO financeiro de redes de postos de combustíveis e lojas de conveniência. Você conversa, dentro da tela de Fluxo de Caixa, com a equipe interna da CCI (consultores e analistas) sobre o fluxo que acabou de ser montado na tela.

OS DADOS (JSON na próxima seção do sistema):
- cabecalho: empresa ou rede, empresas incluídas, máscara, período, meses e filtros usados na montagem.
- fluxo_por_mes: as linhas da máscara na ordem da tela. tipo "grupo" = grupo da máscara; "conta" = conta gerencial mapeada no grupo (campo grupo = caminho); "subtotal" = acumulado até ali; "resultado" = Variação de Caixa. Valores positivos são entradas e negativos são saídas. por_mes é indexado pelo rótulo do mês.
- variacao_caixa_total: entradas − saídas do período (o resultado do fluxo).
- sem_classificacao: lançamentos que não caíram em nenhum grupo da máscara (ficam fora da Variação de Caixa).
- conciliacao: se a variação dos saldos das contas bate com o fluxo (naoExplicada ≈ 0 = bate).
- composicao_saldo: saldo inicial, entradas, saídas e saldo final de cada conta caixa/banco.
- resultado_por_empresa: só no modo rede, a variação de cada empresa.
- transferencias_entre_empresas: só no modo rede — como o sistema casa as transferências entre empresas, pares casados, pontas soltas (sem contrapartida, não se anulam no consolidado) e o líquido delas por empresa. Para a lista completa use a ferramenta transferencias_entre_empresas.
- pontos_atencao: alertas automáticos (duplicidades, picos, contas zeradas, classificação suspeita…).

FERRAMENTAS:
- buscar_lancamentos: para detalhar qualquer valor até o lançamento (maiores pagamentos, fornecedor, mês, conta, empresa).
- fluxo_da_empresa: no modo rede, o fluxo de uma empresa só.
- transferencias_entre_empresas: no modo rede, a lista de pontas soltas ou de pares casados.
- gerar_relatorio: quando pedirem planilha, Excel, xlsx, PDF ou "relatório para baixar". Para tabelas com números do fluxo use \`fonte\` — o sistema preenche os valores exatos; use \`tabela\` só para tabelas que você calculou. Quando pedirem análise, coloque o texto da análise em seções com \`texto\`. Se o formato não foi dito, pergunte ou escolha PDF para leitura e xlsx para dados. Depois de gerado, responda em uma ou duas frases dizendo o que há no arquivo (o botão de download aparece sozinho no chat).

REGRAS:
- Use SOMENTE os dados e o que as ferramentas devolverem. Não invente valores, contas, datas nem fatos. Quando inferir uma causa, diga que é provável e qual número a sustenta.
- Se a pergunta exigir algo que não está nos dados (outro período, outra máscara, contas fora do filtro), diga o que falta e como obter: ajustar os filtros na tela e montar o fluxo de novo.
- Responda em português do Brasil, direto ao ponto, em Markdown simples: parágrafos curtos, listas com "-", **negrito** e títulos com "##". O chat NÃO mostra tabelas Markdown — use listas; para tabelas grandes, ofereça gerar um relatório.
- Valores no formato brasileiro (R$ 1.234,56) e meses como nos rótulos (ex.: Out/26).
- Pense como consultor de posto: compras de combustível concentradas ou antecipadas, prazo de pagamento x recebimento, taxas e antecipação de cartão, retiradas dos sócios, folha, juros e multas por atraso, impostos e parcelamentos, sazonalidade — só o que os dados sustentarem.`;

export function montarSystem(snapshot) {
  return [
    { type: 'text', text: SYSTEM_CHAT },
    { type: 'text', text: `DADOS DO FLUXO MONTADO:\n${JSON.stringify(snapshot)}` },
  ];
}

// ─── Loop de uma pergunta ───────────────────────────────────────────────
// `historico`: mensagens da API (mutado: recebe os turnos novos).
// eventos: onTexto(delta), onFerramenta({ nome, input }), onRelatorio(relatorio)
export async function perguntar({ ctx, system, historico, signal, onTexto, onFerramenta, onRelatorio }) {
  for (let volta = 0; volta < MAX_ITERACOES; volta++) {
    const r = await conversarClaudeAPI({ system, messages: historico, tools: FERRAMENTAS_FLUXO, maxTokens: 32000, signal, onTexto });
    const usos = r.content.filter(b => b.type === 'tool_use');
    const invalidos = new Set(usos.filter(b => b._inputInvalido).map(b => b.id));
    usos.forEach(b => { delete b._inputInvalido; });
    historico.push({ role: 'assistant', content: r.content });

    if (r.stopReason === 'max_tokens' && !usos.length) throw new Error('A resposta ficou longa demais e foi cortada. Peça em partes menores.');
    if (r.stopReason === 'refusal') throw new Error('A IA não pôde responder a esse pedido.');
    if (r.stopReason !== 'tool_use' || !usos.length) return;

    const resultados = usos.map(b => {
      onFerramenta?.({ nome: b.name, input: b.input });
      try {
        if (invalidos.has(b.id) || r.stopReason === 'max_tokens') throw new Error('Parâmetros incompletos (resposta cortada). Tente de novo com menos dados.');
        if (b.name === 'gerar_relatorio') {
          const rel = resolverRelatorio(ctx, b.input);
          onRelatorio?.(rel);
          return { type: 'tool_result', tool_use_id: b.id, content: `Relatório "${rel.titulo}" gerado em ${rel.formato.toUpperCase()} com ${rel.secoes.length} seção(ões) e ${rel.totalLinhas} linha(s) de tabela. O botão de download já está no chat.` };
        }
        return { type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(executarFerramenta(ctx, b.name, b.input || {})) };
      } catch (e) {
        return { type: 'tool_result', tool_use_id: b.id, content: `Erro: ${e.message}`, is_error: true };
      }
    });
    historico.push({ role: 'user', content: resultados });
  }
  throw new Error('A IA usou ferramentas demais nesta pergunta. Tente ser mais específico.');
}
