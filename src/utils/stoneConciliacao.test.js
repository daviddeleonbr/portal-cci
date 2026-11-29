import { describe, expect, it } from 'vitest';
import { cnpjValido, formatarDocumento, podeBaixar, resumoTransacoes, transacoesParaArquivoVendas } from './stoneConciliacao';
import { adivinharColunas } from './layoutsCartoes';

const tx = (o) => ({ capturada: true, cancelada: false, bandeira: 'Visa', modalidade: 'Crédito', autorizacao: '012345',
  valor_capturado: 100, valor_liquido: 97, valor_taxa: 3, data_captura: '2026-11-27 11:30:10', acquirer_transaction_key: '1', ...o });

describe('stoneConciliacao', () => {
  it('valida e formata CNPJ', () => {
    expect(cnpjValido('11.222.333/0001-81')).toBe(true);
    expect(cnpjValido('11222333000182')).toBe(false);
    expect(formatarDocumento('11222333000181')).toBe('11.222.333/0001-81');
  });

  it('só baixa com consentimento aprovado e senha', () => {
    expect(podeBaixar({ status: 'accepted', tem_senha: true })).toBe(true);
    expect(podeBaixar({ status: 'active', tem_senha: true })).toBe(true);
    expect(podeBaixar({ status: 'pending', tem_senha: false })).toBe(false);
    expect(podeBaixar({ status: 'accepted', tem_senha: false })).toBe(false);
  });

  it('vira arquivo de vendas: tira cancelada total, abate parcial, ignora não-captura', () => {
    const { headers, rows, canceladas } = transacoesParaArquivoVendas([
      tx({}),
      tx({ acquirer_transaction_key: '2', cancelada: true, valor_cancelado: 100 }),
      tx({ acquirer_transaction_key: '3', cancelada: true, valor_cancelado: 30 }),
      tx({ acquirer_transaction_key: '4', capturada: false, cancelada: true, valor_cancelado: 50 }),
      tx({ acquirer_transaction_key: '5', parcelas: 3, parcelamento: 'Parcelado lojista', valor_capturado: 300 }),
    ]);
    expect(canceladas).toBe(1);
    expect(rows.map(r => r[3])).toEqual(['100.00', '70.00', '300.00']);
    expect(rows[2][1]).toBe('Crédito parcelado');
    expect(rows[0][4]).toBe('11:30:10');
    // O Diagnosticar mapeia as colunas sozinho pelo layout Stone.
    const cols = adivinharColunas('stone', headers);
    expect(headers[cols.autorizacao]).toBe('Código de autorização');
    expect(headers[cols.valor]).toBe('Valor bruto');
    expect(headers[cols.bandeira]).toBe('Bandeira');
    expect(headers[cols.modalidade]).toBe('Modalidade');
    expect(headers[cols.hora]).toBe('Hora da venda');
  });

  it('resume por bandeira e modalidade', () => {
    const r = resumoTransacoes([tx({}), tx({ bandeira: 'Elo', modalidade: 'Débito', valor_capturado: 50, valor_liquido: 49 }), tx({ capturada: false, cancelada: true, valor_cancelado: 20 })]);
    expect(r.qtd).toBe(2);
    expect(r.bruto).toBe(150);
    expect(r.canceladas).toBe(1);
    expect(r.valorCancelado).toBe(20);
    expect(Object.keys(r.porBandeira)).toEqual(['Visa · Crédito', 'Elo · Débito']);
  });
});
