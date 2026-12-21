import { describe, expect, it } from 'vitest';
import { lerNfse, lerEvento, ehEvento, papelDaEmpresa } from '../../supabase/functions/_shared/nfseXml.js';

const CHAVE = '32054012194270300016000000000014025120000000000011';

const NFSE = `<?xml version="1.0" encoding="utf-8"?>
<NFSe versao="1.00" xmlns="http://www.sped.fazenda.gov.br/nfse">
  <infNFSe Id="NFS${CHAVE}">
    <xLocEmi>Vitória</xLocEmi>
    <xLocPrestacao>Vila Velha</xLocPrestacao>
    <nNFSe>140114</nNFSe>
    <xTribNac>Manutenção de bombas</xTribNac>
    <cStat>100</cStat>
    <dhProc>2026-12-18T10:20:00-03:00</dhProc>
    <emit><CNPJ>19427033000140</CNPJ><xNome>ARQUIVEI SERVICOS &amp; CIA LTDA</xNome></emit>
    <valores><vBC>199.68</vBC><vISSQN>3.99</vISSQN><vTotalRet>10.50</vTotalRet><vLiq>189.18</vLiq></valores>
    <DPS versao="1.00"><infDPS Id="DPS1">
      <dhEmi>2026-12-18T10:15:00-03:00</dhEmi>
      <dCompet>2026-12-18</dCompet>
      <prest><CNPJ>19427033000140</CNPJ></prest>
      <toma><CNPJ>12345678000199</CNPJ><xNome>POSTO CAPIXABA LTDA</xNome></toma>
      <serv><cServ><cTribNac>140101</cTribNac><xDescServ>Manutenção preventiva</xDescServ></cServ></serv>
      <valores><vServPrest><vServ>199.68</vServ></vServPrest>
        <trib><tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>2</tpRetISSQN></tribMun></trib></valores>
    </infDPS></DPS>
  </infNFSe>
</NFSe>`;

const EVENTO = `<evento versao="1.00" xmlns="http://www.sped.fazenda.gov.br/nfse"><infEvento Id="EVT1">
  <dhProc>2026-12-19T09:00:00-03:00</dhProc>
  <pedRegEvento versao="1.00"><infPedReg Id="PRE${CHAVE}101101001">
    <chNFSe>${CHAVE}</chNFSe><dhEvento>2026-12-19T08:59:00-03:00</dhEvento>
    <e101101><xDesc>Cancelamento de NFS-e</xDesc><cMotivo>1</cMotivo></e101101>
  </infPedReg></pedRegEvento></infEvento></evento>`;

describe('lerNfse', () => {
  const n = lerNfse(NFSE);
  it('identifica a nota', () => {
    expect(n.chave).toBe(CHAVE);
    expect(n.numero).toBe('140114');
    expect(n.dataEmissao).toBe('2026-12-18T10:15:00-03:00');
    expect(n.dataCompetencia).toBe('2026-12-18');
  });
  it('lê prestador e tomador (entidades desfeitas)', () => {
    expect(n.prestador).toEqual({ doc: '19427033000140', nome: 'ARQUIVEI SERVICOS & CIA LTDA' });
    expect(n.tomador).toEqual({ doc: '12345678000199', nome: 'POSTO CAPIXABA LTDA' });
    expect(n.intermediario.doc).toBe(null);
  });
  it('lê serviço e valores', () => {
    expect(n.municipio).toBe('Vila Velha');
    expect(n.codigoServico).toBe('140101');
    expect(n.descricaoServico).toBe('Manutenção preventiva');
    expect(n.valorServico).toBe(199.68);
    expect(n.valorLiquido).toBe(189.18);
    expect(n.valorIss).toBe(3.99);
    expect(n.valorRetencoes).toBe(10.5);
    expect(n.issRetido).toBe(true);
  });
  it('não é evento e devolve null para outro XML', () => {
    expect(ehEvento(NFSE)).toBe(false);
    expect(lerNfse('<nfeProc/>')).toBe(null);
  });
});

describe('lerEvento', () => {
  it('cancelamento', () => {
    expect(ehEvento(EVENTO)).toBe(true);
    expect(lerEvento(EVENTO)).toEqual({ chave: CHAVE, tipo: '101101', data: '2026-12-19T08:59:00-03:00', situacao: 'cancelada' });
  });
  it('NFS-e não é evento', () => { expect(lerEvento(NFSE)).toBe(null); });
});

describe('papelDaEmpresa', () => {
  const n = lerNfse(NFSE);
  it('tomador, prestador ou nenhum', () => {
    expect(papelDaEmpresa(n, '12.345.678/0001-99')).toBe('tomador');
    expect(papelDaEmpresa(n, '19427033000140')).toBe('prestador');
    expect(papelDaEmpresa(n, '11111111000111')).toBe(null);
  });
});
