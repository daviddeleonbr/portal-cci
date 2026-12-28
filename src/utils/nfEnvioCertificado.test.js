import { describe, it, expect } from 'vitest';
import {
  embalagemDaUnidade, conversaoDoItem, quantidadeInicial, fatorDoItem, valorUnitario, valorDoItem,
  aceitaDecimal, itensPendentes, passosDoEnvio,
} from './nfEnvioCertificado';

describe('conversaoDoItem', () => {
  it('unidade simples não tem conversão', () => {
    expect(conversaoDoItem({ unidade: 'UN', quantidade: 10 })).toEqual({ embalagem: null, unidades: 1 });
    expect(conversaoDoItem({ unidade: 'L', quantidade: 5000 })).toEqual({ embalagem: null, unidades: 1 });
  });
  it('usa a quantidade tributável em unidades', () => {
    expect(conversaoDoItem({ unidade: 'CX', quantidade: 2, unidade_trib: 'UN', quantidade_trib: 24 })).toEqual({ embalagem: 'caixa', unidades: 12 });
  });
  it('ignora tributável em litro e divisão que não fecha', () => {
    expect(conversaoDoItem({ unidade: 'CX', quantidade: 2, unidade_trib: 'LT', quantidade_trib: 24 }).unidades).toBe(null);
    expect(conversaoDoItem({ unidade: 'CX', quantidade: 5, unidade_trib: 'UN', quantidade_trib: 12 }).unidades).toBe(null);
  });
  it('vínculo da rede vence a sugestão e o XML', () => {
    const x = { unidade: 'FD', quantidade: 1, unidade_trib: 'UN', quantidade_trib: 6, sugestao_codigo: '9', sugestao_fator: 8 };
    expect(conversaoDoItem(x, { fator: 12 })).toEqual({ embalagem: 'fardo', unidades: 12 });
    expect(conversaoDoItem(x).unidades).toBe(8);
    expect(conversaoDoItem(x, { fator: 1 })).toEqual({ embalagem: null, unidades: 1 });
  });
  it('lê o número da unidade e aceita embalagem sem conversão', () => {
    expect(conversaoDoItem({ unidade: 'CX12', quantidade: 1 })).toEqual({ embalagem: 'caixa', unidades: 12 });
    expect(conversaoDoItem({ unidade: 'CX', quantidade: 1 })).toEqual({ embalagem: 'caixa', unidades: null });
    expect(embalagemDaUnidade('PC')).toBe(null);
  });
});

describe('quantidade e valor', () => {
  it('abre em branco, já em caixa quando a nota vem em caixa', () => {
    expect(quantidadeInicial({ unidade: 'CX', quantidade: 2, unidade_trib: 'UN', quantidade_trib: 24 }))
      .toMatchObject({ modo: 'embalagem', embalagem_qtd: '', unidades_por_embalagem: '12' });
    expect(quantidadeInicial({ unidade: 'UN', quantidade: 5 })).toMatchObject({ modo: 'unidade', quantidade: '' });
  });
  it('fator conhecido vence o informado', () => {
    expect(fatorDoItem({ unidade: 'CX12', quantidade: 1 }, null, { unidades_por_embalagem: 6 })).toBe(12);
    expect(fatorDoItem({ unidade: 'CX', quantidade: 1 }, null, { unidades_por_embalagem: 6 })).toBe(6);
    expect(fatorDoItem({ unidade: 'UN', quantidade: 24 }, null, { unidades_por_embalagem: 12 })).toBe(1);
  });
  it('valor unitário pelo valor do item na nota', () => {
    expect(valorUnitario(109.8, 24)).toBe(4.575);
    expect(valorUnitario(100, 0)).toBe(null);
    expect(valorDoItem({ valor_nota: 120, valor_total: 100 })).toBe(120);
    expect(valorDoItem({ valor_nota: null, valor_total: 100 })).toBe(100);
  });
  it('decimal só em peso, volume ou quantidade quebrada', () => {
    expect(aceitaDecimal({ unidade: 'KG', quantidade: 3 })).toBe(true);
    expect(aceitaDecimal({ unidade: 'UN', quantidade: 3 })).toBe(false);
  });
});

describe('passos', () => {
  it('itens carregados valem como ciência feita', () => {
    const itens = [{ produto_id: 'a' }, { nao_veio: true }, {}];
    expect(itensPendentes(itens)).toBe(1);
    const p = passosDoEnvio({ cienciaFeita: false, itens, temFotoNota: true, temBoleto: false });
    expect(p.map(x => x.feito)).toEqual([true, false, true, false]);
  });
});
