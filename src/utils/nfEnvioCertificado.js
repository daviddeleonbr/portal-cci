// Envio da nota com certificado A1 (migration 277, D42): regras puras da lista de
// itens da nota que o recebedor confere (produto do ERP + quantidade).

import { ehMetroCubico } from './nfTanques';

// Unidade comercial do XML → tipo de embalagem do portal ("CX12", "FD", "PCT"…).
const EMBALAGENS = [
  [/^(CX|CXA|CAIXA)$/, 'caixa'],
  [/^(FD|FDO|FARDO)$/, 'fardo'],
  [/^(PCT|PCTE|PACOTE)$/, 'pacote'],
  [/^(DP|DSP|DISPLAY)$/, 'display'],
  [/^(SC|SACO)$/, 'saco'],
];
const letras = (u) => String(u || '').toUpperCase().replace(/[^A-Z]/g, '');

export function embalagemDaUnidade(unidade) {
  const u = letras(unidade);
  return EMBALAGENS.find(([re]) => re.test(u))?.[1] || null;
}

const inteiroDeCaixa = (n) => (Number.isFinite(n) && n >= 2 && Math.abs(n - Math.round(n)) < 0.001 ? Math.round(n) : null);

// Quantas unidades vêm em 1 unidade da nota. Ordem: vínculo da rede → sugestão do
// Autosystem → quantidade tributável do XML (2 CX = 24 UN) → número na unidade (CX12).
// { embalagem: tipo|null, unidades: n|null } — unidades null = embalagem sem conversão conhecida.
export function conversaoDoItem(x, vinculo = null) {
  const embalagem = embalagemDaUnidade(x?.unidade);
  const comTipo = (n) => ({ embalagem: n > 1 ? (embalagem || 'outro') : null, unidades: n });
  if (Number(vinculo?.fator) > 0) return comTipo(Number(vinculo.fator));
  if (x?.sugestao_codigo && Number(x.sugestao_fator) > 0) return comTipo(Number(x.sugestao_fator));
  // uTrib em litro/quilo não é contagem de unidades
  if (/^(UN|UND|UNI|UNID|UNIDADE|PC|PCA|PECA|GF|GFA)$/.test(letras(x?.unidade_trib)) && Number(x?.quantidade) > 0) {
    const n = inteiroDeCaixa(Number(x.quantidade_trib) / Number(x.quantidade));
    if (n) return comTipo(n);
  }
  if (!embalagem) return { embalagem: null, unidades: 1 };
  const sufixo = String(x.unidade).trim().match(/^[A-Za-z]+[\s/.-]*(\d{1,4})$/);
  return { embalagem, unidades: sufixo ? inteiroDeCaixa(Number(sufixo[1])) : null };
}

// Quantidade em branco para o recebedor digitar, já em caixa/fardo quando a nota vem assim.
export function quantidadeInicial(x, vinculo = null) {
  const c = conversaoDoItem(x, vinculo);
  return {
    modo: c.embalagem ? 'embalagem' : 'unidade',
    quantidade: '',
    embalagem_qtd: '',
    embalagem_tipo: c.embalagem || 'caixa',
    unidades_por_embalagem: c.embalagem && c.unidades ? String(c.unidades) : '',
  };
}

// Fator do item (unidades em 1 unidade da nota): o conhecido ou, sem ele, o que o
// recebedor informou na embalagem. Combustível faturado em m³: 1 m³ = 1.000 litros.
export function fatorDoItem(x, vinculo, produto) {
  if (produto?.tanques?.length && ehMetroCubico(x?.unidade)) return 1000;
  return conversaoDoItem(x, vinculo).unidades || Number(produto?.unidades_por_embalagem) || 1;
}

// Quilo, litro e metro aceitam vírgula; o resto é contagem.
export const aceitaDecimal = (x) => !Number.isInteger(Number(x?.quantidade || 0))
  || /^(KG|KGS|QUILO|G|GR|L|LT|LTS|LITRO|LITROS|ML|M|MT|M2|M3|TON)$/.test(String(x?.unidade || '').toUpperCase().trim());

// Valor do item na nota (com desconto, frete, IPI e ST) e o unitário pela quantidade recebida.
export const valorDoItem = (x) => Number(x?.valor_nota ?? x?.valor_total ?? 0);
export function valorUnitario(valor, unidades) {
  const v = Number(valor), n = Number(unidades);
  return v > 0 && n > 0 ? Math.round((v / n) * 10000) / 10000 : null;
}

export const itensPendentes = (itens) => (itens || []).filter(x => !x.produto_id && !x.nao_veio).length;

// Os passos do envio, para a faixa do topo.
export function passosDoEnvio({ cienciaFeita, itens, temFotoNota, temBoleto }) {
  const carregados = (itens || []).length > 0;
  return [
    { chave: 'ciencia', rotulo: 'Ciência', feito: !!cienciaFeita || carregados },
    { chave: 'itens', rotulo: 'Produtos', feito: carregados && itensPendentes(itens) === 0 },
    { chave: 'nota', rotulo: 'Foto da nota', feito: !!temFotoNota },
    { chave: 'boleto', rotulo: 'Foto do boleto', feito: !!temBoleto },
  ];
}
