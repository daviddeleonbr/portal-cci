// Combustível na nota (migration 278, D43): o recebedor escolhe o combustível e
// informa quantos litros entraram em cada tanque daquela unidade. Regras puras.
//
// Tanque (tanquesService): { codigo, nome, capacidade, produto: { id, nome, ... } }
// Gravado no produto da nota: tanques = [{ codigo, nome, capacidade, litros }], com
// TODOS os tanques do combustível (litros 0 = não recebeu) — dá para editar sem ir ao ERP.

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
const digitos = (s) => String(s || '').replace(/\D/g, '');
const unidade = (u) => String(u || '').toUpperCase().replace(/[^A-Z0-9³]/g, '').replace('³', '3');

const GAS = /\bGNV\b|GAS NATURAL/;
// Gasolina 2710.12.59, diesel 2710.19.21, etanol 2207.10/20, biodiesel 3826.
// (2710.19.3x é lubrificante: fica de fora.)
const NCM_COMBUSTIVEL = /^(2710125|2710192|220710|220720|3826)/;
const NOME_COMBUSTIVEL = /^(GASOLINA|ETANOL|ALCOOL (ETILICO )?(HIDRATADO|COMBUSTIVEL)|(OLEO )?DIESEL)\b/;

// O item (da nota ou do ERP) é combustível líquido? Com NCM vale o NCM; sem ele, o nome.
export function pareceCombustivel(x) {
  const ncm = digitos(x?.ncm);
  if (ncm) return NCM_COMBUSTIVEL.test(ncm);
  return NOME_COMBUSTIVEL.test(semAcento(x?.descricao ?? x?.nome));
}

export const ehMetroCubico = (u) => /^(M3|MC)$/.test(unidade(u));
const ehLitro = (u) => /^(L|LT|LTS|LTR|LITRO|LITROS)$/.test(unidade(u));

// Litros do item na nota (as distribuidoras também faturam em m³). null = não dá para saber.
export function litrosDaNota(x) {
  const de = (qtd, un) => {
    const n = Number(qtd);
    if (!(n > 0)) return null;
    if (ehLitro(un)) return n;
    return ehMetroCubico(un) ? Math.round(n * 1e6) / 1000 : null;
  };
  return de(x?.quantidade, x?.unidade) ?? de(x?.quantidade_trib, x?.unidade_trib);
}

// GNV vem por tubulação, em m³: não é descarga em tanque.
const comTanque = (t) => t?.produto?.id != null && !GAS.test(semAcento(t.produto.nome));

export function tanquesDoProduto(tanques, produtoId) {
  if (produtoId == null || produtoId === '') return [];
  return (tanques || []).filter(t => comTanque(t) && String(t.produto.id) === String(produtoId));
}

// Combustíveis que a unidade tem, para escolher sem digitar: [{ produto, tanques }].
export function combustiveisDaUnidade(tanques) {
  const porId = new Map();
  for (const t of (tanques || []).filter(comTanque)) {
    const k = String(t.produto.id);
    if (!porId.has(k)) porId.set(k, { produto: t.produto, tanques: [] });
    porId.get(k).tanques.push(t);
  }
  return [...porId.values()].sort((a, b) => String(a.produto.nome).localeCompare(String(b.produto.nome), 'pt-BR'));
}

// ─── Litros digitados ─────────────────────────────────────────
// "10.000" é dez mil: o ponto é só milhar e quem separa a casa decimal é a vírgula.
export function mascaraLitros(v) {
  const s = String(v ?? '').replace(/[^\d,]/g, '');
  const [int, ...resto] = s.split(',');
  const milhar = int.replace(/^0+(?=\d)/, '').slice(0, 7).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (!resto.length) return milhar;
  return `${milhar || '0'},${resto.join('').slice(0, 3)}`;
}
export function litrosDigitados(v) {
  const n = Number(String(v ?? '').replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}
export const fmtLitros = (n) => `${Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} L`;
const paraCampo = (n) => (Number(n) > 0 ? mascaraLitros(String(Math.round(Number(n) * 1000) / 1000).replace('.', ',')) : '');

// ─── Estado do formulário ↔ colunas ───────────────────────────
export const estadoTanques = (tanques) => (tanques || []).map(t => ({
  codigo: String(t.codigo), nome: t.nome || `Tanque ${t.codigo}`,
  capacidade: Number(t.capacidade) > 0 ? Number(t.capacidade) : null,
  litros: paraCampo(t.litros),
}));

export const totalLitros = (estado) =>
  Math.round((estado || []).reduce((s, t) => s + litrosDigitados(t.litros), 0) * 1000) / 1000;

export const tanquesValidos = (estado) => totalLitros(estado) > 0;

export const passaDaCapacidade = (t) => t.capacidade != null && litrosDigitados(t.litros) > t.capacidade;

// A quantidade do item é a soma dos tanques (o banco confere de novo no trigger).
export function colunasTanques(estado) {
  return {
    tanques: (estado || []).map(t => ({ ...t, litros: litrosDigitados(t.litros) })),
    quantidade: totalLitros(estado),
    embalagem_qtd: null, embalagem_tipo: null, unidades_por_embalagem: null,
  };
}

// Soma dos tanques × litros da nota: { situacao: 'confere' | 'falta' | 'sobra', dif } ou null.
export function compararLitros(total, daNota) {
  if (!(daNota > 0) || !(total > 0)) return null;
  const dif = Math.round((total - daNota) * 1000) / 1000;
  return { situacao: dif === 0 ? 'confere' : dif < 0 ? 'falta' : 'sobra', dif: Math.abs(dif) };
}

// ─── Produto já gravado ───────────────────────────────────────
export const temTanques = (p) => Array.isArray(p?.tanques) && p.tanques.length > 0;
export const tanquesComLitros = (p) => (temTanques(p) ? p.tanques.filter(t => Number(t.litros) > 0) : []);
