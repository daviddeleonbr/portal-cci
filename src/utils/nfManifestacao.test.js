import { describe, it, expect } from 'vitest';
import {
  validadeParaData, dataParaValidade, mascaraValidade, validadeInformada, colunaValidade, abaDaNota, lancadaSemEntradaNoErp, paraCsv, linhaExportacao,
  prazoManifestacao, alertaPrazoManifestacao, pareceDistribuidora,
} from './nfManifestacao';

describe('digitação da validade', () => {
  it('põe as barras sozinha', () => {
    expect(['0', '03', '032', '0327', '15032', '150327', '15032027'].map(mascaraValidade))
      .toEqual(['0', '03', '03/2', '03/27', '15/03/2', '15/03/27', '15/03/2027']);
  });
  it('MM/AAAA também vale', () => {
    expect(validadeParaData(mascaraValidade('032027'))).toBe('2027-03-31');
    expect(validadeParaData(mascaraValidade('122027'))).toBe('2027-12-31');
  });
  it('aceita barra digitada e apagar', () => {
    expect(mascaraValidade('3/27')).toBe('03/27');
    expect(mascaraValidade('03/2')).toBe('03/2');
    expect(mascaraValidade('03/')).toBe('03');
  });
  it('ao adicionar: data válida ou "sem validade"', () => {
    expect(validadeInformada({ texto: '', sem: false })).toBe(false);
    expect(validadeInformada({ texto: '13/27', sem: false })).toBe(false);
    expect(validadeInformada({ texto: '03/27', sem: false })).toBe(true);
    expect(validadeInformada({ texto: '', sem: true })).toBe(true);
    expect(colunaValidade({ texto: '', sem: true })).toBeNull();
    expect(colunaValidade({ texto: '03/27', sem: false })).toBe('2027-03-31');
  });
});

describe('validadeParaData', () => {
  it('aceita DD/MM/AA e DD/MM/AAAA', () => {
    expect(validadeParaData('15/03/27')).toBe('2027-03-15');
    expect(validadeParaData('01/12/2028')).toBe('2028-12-01');
  });
  it('só mês/ano vira o último dia do mês (inclusive fevereiro bissexto)', () => {
    expect(validadeParaData('03/27')).toBe('2027-03-31');
    expect(validadeParaData('02/2028')).toBe('2028-02-29');
    expect(validadeParaData('02/27')).toBe('2027-02-28');
  });
  it('aceita ponto e hífen como separador', () => {
    expect(validadeParaData('10.2027')).toBe('2027-10-31');
    expect(validadeParaData('5-6-27')).toBe('2027-06-05');
  });
  it('vazio é vazio; inválido é null', () => {
    expect(validadeParaData('')).toBe('');
    expect(validadeParaData('   ')).toBe('');
    expect(validadeParaData('31/02/27')).toBeNull();
    expect(validadeParaData('13/27')).toBeNull();
    expect(validadeParaData('abc')).toBeNull();
    expect(validadeParaData('2027')).toBeNull();
  });
});

describe('dataParaValidade', () => {
  it('formata ISO para DD/MM/AAAA', () => {
    expect(dataParaValidade('2027-03-31')).toBe('31/03/2027');
    expect(dataParaValidade(null)).toBe('');
  });
});

describe('abaDaNota', () => {
  it('separa aguardando × em lançamento pelo responsável', () => {
    expect(abaDaNota({ status_portal: 'enviada' })).toBe('aguardando');
    expect(abaDaNota({ status_portal: 'enviada', lancamento_iniciado_por: 'u1' })).toBe('em_lancamento');
  });
  it('pendente e em preenchimento são "para cobrar"', () => {
    expect(abaDaNota({ status_portal: 'pendente' })).toBe('cobrar');
    expect(abaDaNota({ status_portal: 'em_preenchimento' })).toBe('cobrar');
    expect(abaDaNota({ status_portal: 'lancada' })).toBe('lancada');
    expect(abaDaNota({ status_portal: 'devolvida' })).toBe('devolvida');
  });
});

describe('lancadaSemEntradaNoErp', () => {
  it('só a lançada à mão que o ERP não mostra', () => {
    expect(lancadaSemEntradaNoErp({ status_portal: 'lancada', lancada_origem: 'manual', lancada_erp: false })).toBe(true);
    expect(lancadaSemEntradaNoErp({ status_portal: 'lancada', lancada_origem: 'manual', lancada_erp: null })).toBe(false);
    expect(lancadaSemEntradaNoErp({ status_portal: 'lancada', lancada_origem: 'erp', lancada_erp: true })).toBe(false);
    expect(lancadaSemEntradaNoErp({ status_portal: 'enviada', lancada_erp: false })).toBe(false);
  });
});

describe('paraCsv', () => {
  it('usa ; e vírgula decimal, escapando aspas e separadores', () => {
    const csv = paraCsv(
      [{ a: 'Posto "A"; Centro', v: 1234.5 }],
      [{ campo: 'a', titulo: 'Empresa' }, { campo: 'v', titulo: 'Valor' }],
    );
    expect(csv).toBe('Empresa;Valor\r\n"Posto ""A""; Centro";1234,50');
  });
  it('monta a linha de exportação da nota', () => {
    const l = linhaExportacao(
      { cliente: { nome: 'Posto 1' }, razao_social_fornecedor: 'Forn', data_emissao: '2026-12-01', valor: '10', status_portal: 'enviada' },
      { numero: 123, serie: 1, rede: 'Rede X' },
    );
    expect(l).toMatchObject({ rede: 'Rede X', empresa: 'Posto 1', numero: '123', emissao: '01/12/2026', valor: 10 });
  });
});

describe('prazoManifestacao / alertaPrazoManifestacao', () => {
  it('prazo de 90 dias da emissão e dias que faltam', () => {
    expect(prazoManifestacao('2026-10-01', '2026-12-25')).toEqual({ prazo: '2026-12-30', dias: 5 });
    expect(prazoManifestacao('2026-10-01T10:00:00', '2026-12-30')).toEqual({ prazo: '2026-12-30', dias: 0 });
    expect(prazoManifestacao('', '2026-12-30')).toBeNull();
  });
  it('alerta só nota com o cliente, sem manifestação, a até 5 dias', () => {
    const base = { status_portal: 'pendente', data_emissao: '2026-10-01', situacao_manifestacao: 0 };
    expect(alertaPrazoManifestacao(base, '2026-12-24')).toBeNull();               // 6 dias
    expect(alertaPrazoManifestacao(base, '2026-12-25')).toMatchObject({ dias: 5, urgente: false, texto: 'Prazo de manifestação vence em 5 dias (30/12)' });
    expect(alertaPrazoManifestacao(base, '2026-12-29').texto).toBe('Prazo de manifestação vence amanhã');
    expect(alertaPrazoManifestacao(base, '2026-12-30').texto).toBe('Prazo de manifestação vence hoje');
    expect(alertaPrazoManifestacao(base, '2027-01-02')).toMatchObject({ vencido: true, texto: 'Prazo de manifestação venceu em 30/12' });
  });
  it('nota de combustível usa o prazo do banco (20/35 dias) e diz que é combustível', () => {
    const base = { status_portal: 'pendente', data_emissao: '2026-12-01', situacao_manifestacao: 0 };
    expect(prazoManifestacao('2026-12-01', '2026-12-16', 20)).toEqual({ prazo: '2026-12-21', dias: 5 });
    expect(alertaPrazoManifestacao(base, '2026-12-16', { prazo_dias: 20, combustivel: true }))
      .toMatchObject({ dias: 5, combustivel: true, texto: 'Prazo de manifestação (combustível) vence em 5 dias (21/12)' });
    expect(alertaPrazoManifestacao(base, '2026-12-16', { prazo_dias: 35, combustivel: true })).toBeNull();   // 20 dias
    expect(alertaPrazoManifestacao(base, '2026-12-16')).toBeNull();                                          // 90 dias
  });
  it('não alerta nota enviada/lançada nem já manifestada no ERP', () => {
    const base = { data_emissao: '2026-10-01', situacao_manifestacao: 0 };
    expect(alertaPrazoManifestacao({ ...base, status_portal: 'enviada' }, '2026-12-29')).toBeNull();
    expect(alertaPrazoManifestacao({ ...base, status_portal: 'lancada' }, '2026-12-29')).toBeNull();
    expect(alertaPrazoManifestacao({ ...base, status_portal: 'devolvida' }, '2026-12-29')).not.toBeNull();
    expect(alertaPrazoManifestacao({ ...base, status_portal: 'pendente', situacao_manifestacao: 1 }, '2026-12-29')).toBeNull();
  });
});

describe('pareceDistribuidora', () => {
  it('reconhece nomes típicos de distribuidora de combustível', () => {
    expect(pareceDistribuidora('RAIZEN S.A.')).toBe(true);
    expect(pareceDistribuidora('Vibra Energia S.A')).toBe(true);
    expect(pareceDistribuidora('ALESAT COMBUSTIVEIS S.A.')).toBe(true);
    expect(pareceDistribuidora('Ipiranga Produtos de Petróleo S.A.')).toBe(true);
    expect(pareceDistribuidora('Distribuidora de Bebidas Sul Ltda')).toBe(true);   // só sugestão: a CCI decide
  });
  it('não marca fornecedor comum', () => {
    expect(pareceDistribuidora('Ambev S.A.')).toBe(false);
    expect(pareceDistribuidora('Souza Cruz Ltda')).toBe(false);
    expect(pareceDistribuidora('')).toBe(false);
  });
});
