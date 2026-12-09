// Consultoria › Análise de cartões › Painel — modelos puros (sem rede nem tela).
//
// "Cartão" = administradora (Webposto) ou conta de cartão do plano (Autosystem).
// "Tipo" = Crédito / Débito / Carteira digital / PIX / Benefícios / Frota, a partir da
// MODALIDADE cadastrada (cliente_administradoras.modalidade | as_rede_conta_cartao.modalidade);
// sem modalidade, deduz pelo nome ("ELO DEBITO" → Débito). Nada disso é gravado no
// banco: reclassificar não exige reimportar.
// Taxa efetiva do painel = taxa ÷ bruto (decisão de 09/12/2026; a aba "Margem por
// cartão" usa taxa ÷ (taxa + líquido)).

const num = (v) => Number(v) || 0;
const CENTAVO = 0.005;

// Ordem fixa e cor fixa por tipo (a cor segue o tipo, nunca a posição).
// Paleta categórica validada (dataviz, modo claro); "Não classificado" em cinza.
export const TIPOS = [
  { key: 'credito',  label: 'Crédito',          cor: '#257de0' },
  { key: 'debito',   label: 'Débito',           cor: '#f47230' },
  { key: 'carteira', label: 'Carteira digital', cor: '#00b894' },
  { key: 'pix',      label: 'PIX',              cor: '#f2a600' },
  { key: 'beneficio', label: 'Benefícios',      cor: '#ee7fac' },
  { key: 'frota',    label: 'Frota',            cor: '#008a17' },
  { key: 'outros',   label: 'Não classificado', cor: '#8c8c8c' },
];
export const TIPO = Object.fromEntries(TIPOS.map(t => [t.key, t]));
const ORDEM = Object.fromEntries(TIPOS.map((t, i) => [t.key, i]));

export function normalizar(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// Texto livre → tipo (ou null se não reconhece).
function tipoPorTexto(texto) {
  const t = normalizar(texto);
  if (!t) return null;
  if (/\bfrota\b/.test(t)) return 'frota';
  if (/\bpix\b/.test(t)) return 'pix';
  if (/carteira|digital|wallet|\bapp\b|\bapps\b/.test(t)) return 'carteira';
  if (/benef|vale|alimenta|refei|ticket|voucher/.test(t)) return 'beneficio';
  if (/debito|\bdeb\b|maestro|electron/.test(t)) return 'debito';
  if (/credito|\bcred\b|parcelad|pre-?pago/.test(t)) return 'credito';
  return null;
}

// { modalidade, frota, nome } → key de TIPOS. Modalidade cadastrada manda; o nome
// é só a alternativa quando ela falta.
export function tipoCartao({ modalidade, frota, nome } = {}) {
  if (frota) return 'frota';
  return tipoPorTexto(modalidade) || tipoPorTexto(nome) || 'outros';
}

// Monta o classificador de uma rede: (cartao, nomeFallback) → { tipo, nome, porNome }.
//   administradoras: linhas de cliente_administradoras (Webposto)
//   contasCartao:    linhas de as_rede_conta_cartao (Autosystem)
// `porNome` = true quando o tipo saiu do nome (sem modalidade cadastrada).
export function criarClassificador({ administradoras = [], contasCartao = [] } = {}) {
  const cad = new Map();
  administradoras.forEach(a => cad.set(String(a.administradora_codigo), {
    nome: a.descricao, modalidade: a.modalidade, frota: !!a.frota,
  }));
  contasCartao.forEach(c => cad.set(String(c.codigo), {
    nome: c.nome, modalidade: c.modalidade, frota: false,
  }));
  const memo = new Map();
  return (cartao, nomeFallback) => {
    const k = String(cartao);
    if (memo.has(k)) return memo.get(k);
    const c = cad.get(k);
    const nome = String(c?.nome || nomeFallback || k).trim();
    const pelaModalidade = c?.frota ? 'frota' : tipoPorTexto(c?.modalidade);
    const tipo = pelaModalidade || tipoCartao({ nome: `${nome} ${nomeFallback || ''}` });
    const r = { tipo, nome, porNome: !pelaModalidade };
    memo.set(k, r);
    return r;
  };
}

export const taxaPct = (taxa, bruto) => (Math.abs(num(bruto)) > CENTAVO ? (100 * num(taxa)) / num(bruto) : null);
const porTipo = (a, b) => (ORDEM[a.tipo] ?? 99) - (ORDEM[b.tipo] ?? 99);

// ─── Liquidados ─────────────────────────────────────────────────────────────
// dias: [{ data, cartao, cartao_nome, bruto, taxa, liquido, ajuste, qtd }] (RPC)
// → { tipos: [{ tipo, bruto, liquido, taxa, taxaPct, cartoes: [{ cartao, nome, …, dias: [] }] }], totais }
export function agregarLiquidados(dias = [], classificar) {
  const tipos = new Map();
  dias.forEach(d => {
    const { tipo, nome } = classificar(d.cartao, d.cartao_nome);
    const t = tipos.get(tipo) || { tipo, bruto: 0, liquido: 0, taxa: 0, ajuste: 0, qtd: 0, cartoes: new Map() };
    const c = t.cartoes.get(String(d.cartao)) || { cartao: String(d.cartao), nome, bruto: 0, liquido: 0, taxa: 0, ajuste: 0, qtd: 0, dias: [] };
    const v = { bruto: num(d.bruto), liquido: num(d.liquido), taxa: num(d.taxa), ajuste: num(d.ajuste), qtd: num(d.qtd) };
    for (const k of Object.keys(v)) { t[k] += v[k]; c[k] += v[k]; }
    c.dias.push({ data: String(d.data).slice(0, 10), ...v, taxaPct: taxaPct(v.taxa, v.bruto) });
    t.cartoes.set(String(d.cartao), c);
    tipos.set(tipo, t);
  });
  const lista = [...tipos.values()].map(t => ({
    ...t,
    taxaPct: taxaPct(t.taxa, t.bruto),
    cartoes: [...t.cartoes.values()]
      .map(c => ({ ...c, taxaPct: taxaPct(c.taxa, c.bruto), dias: c.dias.sort((a, b) => a.data.localeCompare(b.data)) }))
      .sort((a, b) => b.bruto - a.bruto || a.nome.localeCompare(b.nome)),
  })).sort(porTipo);
  const tot = lista.reduce((s, t) => ({ bruto: s.bruto + t.bruto, liquido: s.liquido + t.liquido, taxa: s.taxa + t.taxa, ajuste: s.ajuste + t.ajuste }),
    { bruto: 0, liquido: 0, taxa: 0, ajuste: 0 });
  return { tipos: lista, totais: { ...tot, taxaPct: taxaPct(tot.taxa, tot.bruto) } };
}

// Os 12 meses que terminam em `mes` ('YYYY-MM-01').
export function ultimos12Meses(mes) {
  const [y, m] = String(mes).split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (11 - i), 1));
    return d.toISOString().slice(0, 10);
  });
}

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const rotuloMes = (iso) => { const [y, m] = String(iso).split('-'); return `${MESES_CURTOS[Number(m) - 1]}/${String(y).slice(2)}`; };

// meses: [{ mes, cartao, cartao_nome, bruto, taxa }] → série mensal da taxa ÷ bruto por tipo.
// → { pontos: [{ mes, rotulo, credito: 2.9, debito: 0.8, … }], tipos: ['credito', …] }
export function serieMensalPorTipo(meses = [], classificar, mesFinal) {
  const eixo = ultimos12Meses(mesFinal);
  const acc = new Map(); // `${mes}|${tipo}` → { bruto, taxa }
  const presentes = new Set();
  meses.forEach(r => {
    const { tipo } = classificar(r.cartao, r.cartao_nome);
    const k = `${String(r.mes).slice(0, 10)}|${tipo}`;
    const g = acc.get(k) || { bruto: 0, taxa: 0 };
    g.bruto += num(r.bruto); g.taxa += num(r.taxa);
    acc.set(k, g);
    if (Math.abs(num(r.bruto)) > CENTAVO) presentes.add(tipo);
  });
  const tipos = TIPOS.map(t => t.key).filter(k => presentes.has(k));
  const pontos = eixo.map(mes => {
    const p = { mes, rotulo: rotuloMes(mes) };
    tipos.forEach(t => { const g = acc.get(`${mes}|${t}`); p[t] = g ? taxaPct(g.taxa, g.bruto) : null; });
    return p;
  });
  return { pontos, tipos };
}

// Taxa diária (÷ bruto) por tipo, só dos cartões marcados. dias = linhas da RPC do mês.
export function serieDiariaPorTipo(dias = [], classificar, marcados) {
  const acc = new Map();
  const presentes = new Set();
  const datas = new Set();
  dias.forEach(d => {
    if (marcados && !marcados.has(String(d.cartao))) return;
    const { tipo } = classificar(d.cartao, d.cartao_nome);
    const data = String(d.data).slice(0, 10);
    const k = `${data}|${tipo}`;
    const g = acc.get(k) || { bruto: 0, taxa: 0 };
    g.bruto += num(d.bruto); g.taxa += num(d.taxa);
    acc.set(k, g);
    presentes.add(tipo); datas.add(data);
  });
  const tipos = TIPOS.map(t => t.key).filter(k => presentes.has(k));
  const pontos = [...datas].sort().map(data => {
    const p = { data, dia: data.slice(8, 10) };
    tipos.forEach(t => { const g = acc.get(`${data}|${t}`); p[t] = g ? taxaPct(g.taxa, g.bruto) : null; });
    return p;
  });
  return { pontos, tipos };
}

// Meses (dos 12 até `mes`) que ainda não foram importados para alguma das empresas.
// importados: [{ empresa_codigo, mes }]. `mesCorrente` nunca conta como importado
// por inteiro (o painel atualiza os últimos dias dele ao abrir).
export function mesesFaltando(importados = [], empresas = [], mes) {
  const tem = new Set(importados.map(i => `${Number(i.empresa_codigo)}|${String(i.mes).slice(0, 10)}`));
  return ultimos12Meses(mes).filter(m => empresas.some(e => !tem.has(`${Number(e)}|${m}`)));
}

// Junta meses seguidos em blocos de até `max` meses → [{ de, ate }] (último dia do mês
// limitado a `ateMax`).
export function blocosDeMeses(meses = [], ateMax, max = 3) {
  const fimDoMes = (iso) => { const [y, m] = iso.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
  const ordenados = [...meses].sort();
  const blocos = [];
  let atual = null;
  ordenados.forEach(m => {
    const seguido = atual && (() => { const [y, mm] = atual.ultimo.split('-').map(Number); return new Date(Date.UTC(y, mm, 1)).toISOString().slice(0, 10) === m; })();
    if (atual && seguido && atual.n < max) { atual.ultimo = m; atual.n++; }
    else { if (atual) blocos.push(atual); atual = { primeiro: m, ultimo: m, n: 1 }; }
  });
  if (atual) blocos.push(atual);
  return blocos.map(b => {
    const fim = fimDoMes(b.ultimo);
    return { de: b.primeiro, ate: ateMax && fim > ateMax ? ateMax : fim };
  }).filter(b => b.de <= b.ate);
}

// ─── Em aberto ──────────────────────────────────────────────────────────────
// Entrada normalizada (Webposto e Autosystem saem igual):
//   vencer:  [{ cartao, nome, vencto, valor, qtd }]  (hoje em diante)
//   atraso:  [{ cartao, nome, valor, qtd }]
//   detalhe: [{ cartao, empresa, vencto, data, valor, documento }]  (vencidos)
export function agregarAbertos({ vencer = [], atraso = [], detalhe = [] } = {}, classificar, hoje, maxDatas = 10) {
  const totais = { atraso: 0, qtdAtraso: 0, hoje: 0, qtdHoje: 0, aVencer: 0, qtdAVencer: 0 };

  // Em atraso: tipo › cartão › títulos
  const tiposAtraso = new Map();
  const detPorCartao = new Map();
  detalhe.forEach(t => {
    const k = String(t.cartao);
    if (!detPorCartao.has(k)) detPorCartao.set(k, []);
    detPorCartao.get(k).push(t);
  });
  atraso.forEach(a => {
    const { tipo, nome } = classificar(a.cartao, a.nome);
    totais.atraso += num(a.valor); totais.qtdAtraso += num(a.qtd);
    const t = tiposAtraso.get(tipo) || { tipo, valor: 0, qtd: 0, cartoes: [] };
    t.valor += num(a.valor); t.qtd += num(a.qtd);
    t.cartoes.push({ cartao: String(a.cartao), nome, valor: num(a.valor), qtd: num(a.qtd), titulos: detPorCartao.get(String(a.cartao)) || [] });
    tiposAtraso.set(tipo, t);
  });
  const emAtraso = [...tiposAtraso.values()]
    .map(t => ({ ...t, cartoes: t.cartoes.sort((a, b) => b.valor - a.valor) }))
    .sort(porTipo);

  // A vencer: tipo × cartão × próximas datas (hoje incluso)
  const linhas = new Map();
  const datas = new Set();
  vencer.forEach(v => {
    const valor = num(v.valor);
    if (v.vencto === hoje) { totais.hoje += valor; totais.qtdHoje += num(v.qtd); }
    else if (v.vencto > hoje) { totais.aVencer += valor; totais.qtdAVencer += num(v.qtd); }
    else return;
    const { tipo, nome } = classificar(v.cartao, v.nome);
    const k = String(v.cartao);
    const l = linhas.get(k) || { tipo, cartao: k, nome, total: 0, porData: {} };
    l.total += valor;
    l.porData[v.vencto] = (l.porData[v.vencto] || 0) + valor;
    linhas.set(k, l);
    datas.add(v.vencto);
  });
  const proximas = [...datas].sort().slice(0, maxDatas);
  const linhasVencer = [...linhas.values()].sort((a, b) => porTipo(a, b) || b.total - a.total);
  const totalPorData = Object.fromEntries(proximas.map(d => [d, linhasVencer.reduce((s, l) => s + (l.porData[d] || 0), 0)]));

  return { totais, emAtraso, aVencer: { datas: proximas, linhas: linhasVencer, totalPorData, maisDatas: datas.size > proximas.length } };
}

// Títulos de cartão do Webposto (CARTAO, pendentes) → entrada de agregarAbertos.
// Os vencidos chegam só da janela pedida (o serviço limita os dias).
export function abertosWebposto(titulos = [], hoje, maxDetalhe = 3000) {
  const vencer = new Map(), atraso = new Map(), detalhe = [];
  titulos.forEach(c => {
    if (c.pendente === false) return;
    const vencto = String(c.vencimento || '').slice(0, 10);
    if (!vencto) return;
    const cartao = String(c.administradoraCodigo ?? '?');
    const nome = String(c.adiministradoraDescricao || c.administradoraDescricao || '').trim();
    const valor = num(c.valor);
    if (vencto >= hoje) {
      const k = `${cartao}|${vencto}`;
      const g = vencer.get(k) || { cartao, nome, vencto, valor: 0, qtd: 0 };
      g.valor += valor; g.qtd += 1; vencer.set(k, g);
    } else {
      const g = atraso.get(cartao) || { cartao, nome, valor: 0, qtd: 0 };
      g.valor += valor; g.qtd += 1; atraso.set(cartao, g);
      detalhe.push({
        cartao, empresa: c.empresaCodigo ?? null, vencto, data: String(c.dataMovimento || '').slice(0, 10), valor,
        documento: [c.autorizacao && `Aut. ${c.autorizacao}`, c.nsu && `NSU ${c.nsu}`].filter(Boolean).join(' · '),
      });
    }
  });
  detalhe.sort((a, b) => a.vencto.localeCompare(b.vencto) || a.data.localeCompare(b.data));
  return {
    vencer: [...vencer.values()], atraso: [...atraso.values()],
    detalhe: detalhe.slice(0, maxDetalhe), detalheTruncado: detalhe.length > maxDetalhe,
  };
}
