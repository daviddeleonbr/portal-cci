import { describe, it, expect } from 'vitest';
import { lerNfeXml, compararQuantidade, compararPreco, textoDosBytes, ehXml } from './nfeXml';

const CHAVE = '35261212345678000199550010000123451000123456';
const xml = (dets, extra = '') => `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${CHAVE}" versao="4.00">
<emit><CNPJ>12345678000199</CNPJ><xNome>Distribuidora &amp; Cia</xNome></emit>
${dets}</infNFe></NFe>${extra}</nfeProc>`;
const det = (n, p) => `<det nItem="${n}"><prod>${p}</prod><imposto><ICMS/></imposto></det>`;

describe('lerNfeXml', () => {
  it('lê chave, emitente e itens', () => {
    const r = lerNfeXml(xml(
      det(1, '<cProd>0001</cProd><cEAN>7891000100103</cEAN><xProd>REFRI COLA 2L</xProd><NCM>22021000</NCM><CFOP>5405</CFOP><uCom>CX</uCom><qCom>2.0000</qCom><vUnCom>54.900000</vUnCom><vProd>109.80</vProd><cEANTrib>7891000100110</cEANTrib>')
      + det(2, '<cProd>ABC</cProd><cEAN>SEM GTIN</cEAN><xProd>SALGADO P&amp;Q</xProd><uCom>UN</uCom><qCom>10</qCom><vUnCom>1,5</vUnCom><vProd>15</vProd>'),
    ));
    expect(r.chave).toBe(CHAVE);
    expect(r.cnpjEmitente).toBe('12345678000199');
    expect(r.itens).toHaveLength(2);
    expect(r.itens[0]).toMatchObject({
      n_item: 1, codigo_fornecedor: '0001', ean: '7891000100103', ean_trib: '7891000100110',
      descricao: 'REFRI COLA 2L', unidade: 'CX', quantidade: 2, valor_unitario: 54.9, valor_total: 109.8,
    });
    expect(r.itens[1]).toMatchObject({ ean: '', descricao: 'SALGADO P&Q', quantidade: 10, valor_unitario: 1.5 });
  });

  it('aceita prefixo de namespace e lixo depois do fim', () => {
    const r = lerNfeXml(`<ns:nfeProc><ns:NFe><ns:infNFe Id="NFe${CHAVE}"><ns:emit><ns:CNPJ>1</ns:CNPJ></ns:emit>`
      + `<ns:det nItem="1"><ns:prod><ns:cProd>X</ns:cProd><ns:qCom>3</ns:qCom></ns:prod></ns:det></ns:infNFe></ns:NFe></ns:nfeProc>\u0000lixo`);
    expect(r.itens[0]).toMatchObject({ codigo_fornecedor: 'X', quantidade: 3 });
  });

  it('recusa resumo sem itens e arquivo que não é NF-e', () => {
    expect(() => lerNfeXml(xml(''))).toThrow(/não tem itens/);
    expect(() => lerNfeXml('<html></html>')).toThrow(/não é o XML/);
  });
});

describe('compararQuantidade', () => {
  it('esperado = qtd do XML × fator', () => {
    expect(compararQuantidade({ quantidade: 2, fator: 12 }, { quantidade: 24 })).toMatchObject({ situacao: 'confere', esperado: 24 });
    expect(compararQuantidade({ quantidade: 2, fator: 12 }, { quantidade: 20 })).toMatchObject({ situacao: 'falta', dif: -4 });
    expect(compararQuantidade({ quantidade: 1 }, { quantidade: 2 })).toMatchObject({ situacao: 'sobra', dif: 1 });
    expect(compararQuantidade({ quantidade: 1 }, null).situacao).toBe('sem_ligacao');
    expect(compararQuantidade({ quantidade: 1, nao_veio: true }, null).situacao).toBe('nao_veio');
  });
});

describe('compararPreco', () => {
  const x = { valor_unitario: 54.9, valor_total: 109.8, unidade: 'CX' };
  it('por unidade quando a última compra traz o preço unitário', () => {
    const r = compararPreco(x, { quantidade: 24 }, { preco_unidade: 4.575 });
    expect(r).toMatchObject({ modo: 'unidade', situacao: 'confere' });
  });
  it('por embalagem com a mesma unidade comercial', () => {
    const r = compararPreco(x, { quantidade: 24 }, { preco: 50, unidade: 'cx' });
    expect(r.situacao).toBe('diferente');
    expect(r.pct).toBeCloseTo(9.8, 1);
  });
  it('sem comparação quando a embalagem é outra e o valor difere', () => {
    expect(compararPreco(x, { quantidade: 24 }, { preco: 4.5, unidade: 'UN' }).situacao).toBe('sem_comparacao');
    expect(compararPreco(x, { quantidade: 24 }, null).situacao).toBe('sem_historico');
    expect(compararPreco(x, null, { preco: 1 }).situacao).toBe('sem_ligacao');
  });
});

describe('utilitários', () => {
  it('decodifica UTF-8 e cai para Windows-1252', () => {
    expect(textoDosBytes(new TextEncoder().encode('Ação'))).toBe('Ação');
    expect(textoDosBytes(new Uint8Array([0x41, 0xe7, 0xe3, 0x6f]))).toBe('Ação');
  });
  it('reconhece arquivo XML', () => {
    expect(ehXml({ nome_original: 'nota.XML' })).toBe(true);
    expect(ehXml({ mime_type: 'text/xml' })).toBe(true);
    expect(ehXml({ nome_original: 'nota.pdf', mime_type: 'application/pdf' })).toBe(false);
  });
});
