import { describe, it, expect } from 'vitest';
import {
  rotuloQuem, rotuloFinalidade, dataHoraBrasilia, intervaloPeriodo, linhasUso, csvUso,
} from './nfCertificadoUso';

describe('rotuloQuem', () => {
  it('usuário da CCI aparece pelo nome; do cliente, com "(cliente)"', () => {
    expect(rotuloQuem({ usuario_nome: 'Ana', usuario_tipo: 'admin' })).toBe('Ana');
    expect(rotuloQuem({ usuario_nome: 'Bruno', usuario_tipo: 'cliente' })).toBe('Bruno (cliente)');
  });
  it('uso automático diz que foi automático', () => {
    expect(rotuloQuem({ usuario_nome: 'Ciência automática', usuario_tipo: 'sistema', automatico: true })).toBe('Ciência automática (automático)');
    expect(rotuloQuem({ usuario_nome: 'Sistema', usuario_tipo: 'sistema' })).toBe('Sistema (automático)');
    expect(rotuloQuem({ automatico: true })).toBe('Sistema (automático)');
  });
  it('sem nome e sem ser automático', () => {
    expect(rotuloQuem({ usuario_tipo: 'admin' })).toBe('Usuário não identificado');
  });
});

describe('rotuloFinalidade', () => {
  it('traduz as finalidades conhecidas e mantém as desconhecidas', () => {
    expect(rotuloFinalidade('ciencia')).toBe('Ciência da Operação (NF-e)');
    expect(rotuloFinalidade('nfse_distribuicao')).toBe('Sincronização de NFS-e (ADN)');
    expect(rotuloFinalidade('outra')).toBe('outra');
  });
});

describe('dataHoraBrasilia', () => {
  it('converte para o horário de Brasília', () => {
    expect(dataHoraBrasilia('2026-12-21T13:05:09Z')).toBe('21/12/2026 10:05:09');
  });
  it('vazio ou inválido é vazio', () => {
    expect(dataHoraBrasilia(null)).toBe('');
    expect(dataHoraBrasilia('xx')).toBe('');
  });
});

describe('intervaloPeriodo', () => {
  it('fim inclusivo: vai até a meia-noite do dia seguinte em Brasília', () => {
    expect(intervaloPeriodo('2026-12-01', '2026-12-31')).toEqual({
      desde: '2026-12-01T03:00:00.000Z', ateExclusivo: '2027-01-01T03:00:00.000Z',
    });
  });
  it('recusa período invertido ou incompleto', () => {
    expect(() => intervaloPeriodo('2026-12-10', '2026-12-01')).toThrow();
    expect(() => intervaloPeriodo('', '2026-12-01')).toThrow();
  });
});

describe('linhasUso / csvUso', () => {
  const reg = {
    id: 1, criado_em: '2026-12-21T13:05:09Z', raiz: '12345678', cnpj: '12345678000190', cliente_id: 'c1',
    finalidade: 'consulta_xml', resultado: 'ok', usuario_nome: 'Ana', usuario_tipo: 'admin',
    chave: '3'.repeat(44), detalhe: '138 Documento localizado; XML "completo"',
  };
  it('monta a linha com empresa, CNPJ formatado e rótulos', () => {
    const [l] = linhasUso([reg], new Map([['c1', 'Posto Centro']]));
    expect(l).toMatchObject({
      data_hora: '21/12/2026 10:05:09', finalidade: 'Consulta do XML na SEFAZ (NF-e)', resultado: 'Concluído',
      usuario: 'Ana', empresa: 'Posto Centro', cnpj: '12.345.678/0001-90', raiz: '12345678',
    });
  });
  it('CSV começa com BOM, usa ";" e escapa aspas e ponto e vírgula', () => {
    const csv = csvUso([reg], new Map());
    expect(csv.startsWith('\uFEFFData e hora (Brasília);Finalidade;')).toBe(true);
    expect(csv).toContain('"138 Documento localizado; XML ""completo"""');
  });
});
