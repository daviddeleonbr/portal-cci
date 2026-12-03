import { describe, expect, it } from 'vitest';
import { vendasParaTransacoes, nomeOperadora, nomeBandeira, modalidadeDoProduto } from './boaVistaEextrato';

const norm = {
  bandeira: (s) => String(s || '').trim().toUpperCase(),
  modalidade: (s) => (/d[eé]b/i.test(s) ? 'DEBITO' : /cr[eé]d/i.test(s) ? 'CREDITO' : String(s || '').toUpperCase()),
  autorizacao: (s) => String(s || '').replace(/[^0-9a-zA-Z]/g, '').toUpperCase().replace(/^0+(?=\d)/, ''),
};

// Formato do exemplo JSON do manual (retorno/v9/venda).
const venda = (extra = {}) => ({
  dataVenda: '2026-11-27', nsu: '88888', autorizacao: '068683', plano: '1', rede: '2', bandeira: '1',
  produto: 'D', valorVenda: 39.9, horaVenda: '12:32:48', codigoLojaErp: '3', statusConciliacao: 1, ...extra,
});

describe('Boa Vista e-extrato → transações do diagnóstico', () => {
  it('traduz os códigos das tabelas I e II e o produto', () => {
    expect(nomeOperadora('2')).toBe('CIELO');
    expect(nomeOperadora(110)).toBe('SIPAG');
    expect(nomeBandeira('7')).toBe('ELO');
    expect(nomeBandeira(99999)).toBe('BANDEIRA 99999');
    expect(modalidadeDoProduto('C')).toBe('Crédito');
    expect(modalidadeDoProduto('D')).toBe('Débito');
  });

  it('monta a chave igual à dos arquivos e marca parcelado pelo plano', () => {
    const r = vendasParaTransacoes([venda(), venda({ autorizacao: '111', plano: '3', produto: 'C', valorVenda: 300 })], norm);
    expect(r.lista).toHaveLength(2);
    expect(r.lista[0]).toMatchObject({ adquirente: 'CIELO', bandeira: 'VISA', modalidade: 'DEBITO', autorizacao: '68683', valor: 39.9, parceladoEquals: false });
    expect(r.lista[0].key).toBe('CIELO|VISA|DEBITO|68683|39.90');
    expect(r.lista[1]).toMatchObject({ parceladoEquals: true, parcelasEquals: 3 });
    expect([...r.cobertos]).toEqual(['CIELO']);
    expect(r.total).toBeCloseTo(339.9);
  });

  it('descarta canceladas e usa o NSU quando falta autorização', () => {
    const r = vendasParaTransacoes([
      venda({ status: 'CAN' }),
      venda({ autorizacao: '', nsu: '00777' }),
      venda({ autorizacao: '', nsu: '', valorVenda: 10 }),
    ], norm);
    expect(r.canceladas).toBe(1);
    expect(r.ignoradas).toBe(1);
    expect(r.lista.map(t => t.autorizacao)).toEqual(['777']);
  });
});
