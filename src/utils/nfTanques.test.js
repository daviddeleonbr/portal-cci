import { describe, it, expect } from 'vitest';
import {
  pareceCombustivel, litrosDaNota, tanquesDoProduto, combustiveisDaUnidade, mascaraLitros, litrosDigitados,
  estadoTanques, totalLitros, tanquesValidos, passaDaCapacidade, colunasTanques, compararLitros, tanquesComLitros,
} from './nfTanques';
import { textoQuantidade } from './nfQuantidade';
import { fatorDoItem } from './nfEnvioCertificado';

const GASOLINA = { id: 199286, nome: 'GASOLINA COMUM' };
const UNIDADE = [
  { codigo: 102, nome: 'TANQUE 02', capacidade: 15000, produto: GASOLINA },
  { codigo: 104, nome: 'TANQUE 04', capacidade: 10000, produto: GASOLINA },
  { codigo: 105, nome: 'TANQUE 05', capacidade: 10000, produto: { id: 199295, nome: 'DIESEL S500' } },
  { codigo: 106, nome: 'TANQUE 06', capacidade: 10000, produto: { id: 199298, nome: 'GÁS NATURAL VEICULAR' } },
  { codigo: 107, nome: 'DESATIVADO', capacidade: null, produto: null },
];

describe('reconhecer combustível', () => {
  it('pelo NCM, sem confundir com lubrificante', () => {
    expect(pareceCombustivel({ ncm: '27101259', descricao: 'GASOLINA C COMUM' })).toBe(true);
    expect(pareceCombustivel({ ncm: '2710.19.21', descricao: 'OLEO DIESEL B S10' })).toBe(true);
    expect(pareceCombustivel({ ncm: '22071090' })).toBe(true);
    expect(pareceCombustivel({ ncm: '27101932', descricao: 'OLEO LUBRIFICANTE 20W50' })).toBe(false);
    expect(pareceCombustivel({ ncm: '38119090', descricao: 'GASOLINA ADITIVO FRASCO' })).toBe(false);
  });
  it('pelo nome quando não há NCM', () => {
    expect(pareceCombustivel({ nome: 'Óleo Diesel S10' })).toBe(true);
    expect(pareceCombustivel({ nome: 'ADITIVO DIESEL 200ML' })).toBe(false);
    expect(pareceCombustivel(null)).toBe(false);
  });
});

describe('litros da nota', () => {
  it('litro, m³ e unidade tributável', () => {
    expect(litrosDaNota({ quantidade: 10000, unidade: 'LT' })).toBe(10000);
    expect(litrosDaNota({ quantidade: 10.5, unidade: 'M3' })).toBe(10500);
    expect(litrosDaNota({ quantidade: 5, unidade: 'M³' })).toBe(5000);
    expect(litrosDaNota({ quantidade: 1, unidade: 'CARGA', quantidade_trib: 5000, unidade_trib: 'L' })).toBe(5000);
    expect(litrosDaNota({ quantidade: 1, unidade: 'UN' })).toBe(null);
  });
  it('o fator que a CCI compara acompanha a nota em m³', () => {
    const p = { quantidade: 10000, tanques: [{ codigo: '1', litros: 10000 }] };
    expect(fatorDoItem({ quantidade: 10, unidade: 'M3' }, null, p)).toBe(1000);
    expect(fatorDoItem({ quantidade: 10000, unidade: 'L' }, null, p)).toBe(1);
    expect(fatorDoItem({ quantidade: 10, unidade: 'M3' }, null, { quantidade: 10 })).toBe(1);
  });
});

describe('tanques da unidade', () => {
  it('só os do produto escolhido, mesmo com o código em texto', () => {
    expect(tanquesDoProduto(UNIDADE, '199286').map(t => t.codigo)).toEqual([102, 104]);
    expect(tanquesDoProduto(UNIDADE, null)).toEqual([]);
    expect(tanquesDoProduto(UNIDADE, 999)).toEqual([]);
  });
  it('GNV e tanque sem produto ficam de fora', () => {
    expect(tanquesDoProduto(UNIDADE, 199298)).toEqual([]);
    expect(combustiveisDaUnidade(UNIDADE).map(c => [c.produto.nome, c.tanques.length]))
      .toEqual([['DIESEL S500', 1], ['GASOLINA COMUM', 2]]);
  });
});

describe('litros digitados', () => {
  it('ponto é milhar, vírgula é decimal', () => {
    expect(mascaraLitros('10000')).toBe('10.000');
    expect(mascaraLitros('10.000')).toBe('10.000');
    expect(litrosDigitados('10.000')).toBe(10000);
    expect(litrosDigitados(mascaraLitros('4987,5'))).toBe(4987.5);
    expect(mascaraLitros('12,3456')).toBe('12,345');
    expect(mascaraLitros('abc')).toBe('');
  });
  it('soma, valida e grava todos os tanques', () => {
    const e = estadoTanques(tanquesDoProduto(UNIDADE, 199286));
    expect(tanquesValidos(e)).toBe(false);
    e[0].litros = '6.000'; e[1].litros = '3.999,5';
    expect(totalLitros(e)).toBe(9999.5);
    const c = colunasTanques(e);
    expect(c).toMatchObject({ quantidade: 9999.5, embalagem_qtd: null });
    expect(c.tanques).toEqual([
      { codigo: '102', nome: 'TANQUE 02', capacidade: 15000, litros: 6000 },
      { codigo: '104', nome: 'TANQUE 04', capacidade: 10000, litros: 3999.5 },
    ]);
    expect(estadoTanques(c.tanques).map(t => t.litros)).toEqual(['6.000', '3.999,5']); // reabrir para editar
  });
  it('avisa acima da capacidade e a diferença para a nota', () => {
    expect(passaDaCapacidade({ capacidade: 10000, litros: '10.001' })).toBe(true);
    expect(passaDaCapacidade({ capacidade: null, litros: '99.999' })).toBe(false);
    expect(compararLitros(10000, 10000)).toEqual({ situacao: 'confere', dif: 0 });
    expect(compararLitros(8000, 10000)).toEqual({ situacao: 'falta', dif: 2000 });
    expect(compararLitros(8000, null)).toBe(null);
  });
  it('texto do item em litros', () => {
    const p = { quantidade: 10000, tanques: [{ codigo: '1', litros: 10000 }, { codigo: '2', litros: 0 }] };
    expect(textoQuantidade(p)).toBe('10.000 litros');
    expect(tanquesComLitros(p)).toHaveLength(1);
  });
});
