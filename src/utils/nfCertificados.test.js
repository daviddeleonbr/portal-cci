import { describe, it, expect } from 'vitest';
import {
  raizDoCnpj, situacaoCertificado, agruparPorRaiz, contarSituacoes, resumoPorRede, certificadoDeOutraEmpresa,
} from './nfCertificados';

const AGORA = Date.parse('2026-12-28T12:00:00Z');
const em = (dias) => new Date(AGORA + dias * 864e5).toISOString();
const emp = (id, cnpj, extra = {}) => ({ id, nome: id, cnpj, status: 'ativo', ...extra });
const A1 = '11.111.111/0001-11', A2 = '11111111000222', B = '22222222000133', C = '33333333000144';

describe('raizDoCnpj', () => {
  it('aceita com e sem máscara e recusa CNPJ incompleto', () => {
    expect(raizDoCnpj(A1)).toBe('11111111');
    expect(raizDoCnpj(A2)).toBe('11111111');
    expect(raizDoCnpj('1111')).toBe('');
    expect(raizDoCnpj(null)).toBe('');
  });
});

describe('situacaoCertificado', () => {
  it('separa sem, vencido, vencendo e válido', () => {
    expect(situacaoCertificado(null, AGORA).chave).toBe('sem');
    expect(situacaoCertificado({ validade: em(-1) }, AGORA).chave).toBe('vencido');
    expect(situacaoCertificado({ validade: em(0) }, AGORA).chave).toBe('vencido');
    expect(situacaoCertificado({ validade: em(30) }, AGORA)).toEqual({ chave: 'vencendo', dias: 30 });
    expect(situacaoCertificado({ validade: em(31) }, AGORA).chave).toBe('valido');
  });
});

describe('agruparPorRaiz', () => {
  it('junta matriz e filiais, traz o certificado e a UF do cadastro', () => {
    const { grupos } = agruparPorRaiz(
      [emp('Filial', A2, { estado: 'mg' }), emp('Beta', B, { estado: 'SP' }), emp('Matriz', A1)],
      [{ raiz: '22222222', uf: 'ES', validade: em(100) }],
    );
    expect(grupos.map(g => [g.raiz, g.empresas.map(e => e.id), g.uf])).toEqual([
      ['22222222', ['Beta'], 'ES'],
      ['11111111', ['Filial', 'Matriz'], 'MG'],
    ]);
    expect(grupos[1].certificado).toBeNull();
    expect(contarSituacoes(grupos, AGORA)).toEqual({ total: 2, valido: 1, vencendo: 0, vencido: 0, sem: 1 });
  });

  it('inativa sem certificado some; com certificado continua; sem CNPJ vai à parte', () => {
    const { grupos, semCnpj } = agruparPorRaiz(
      [emp('X', B, { status: 'inativo' }), emp('Y', C, { status: 'inativo' }), emp('Z', '')],
      [{ raiz: '33333333', validade: em(5) }],
    );
    expect(grupos.map(g => g.raiz)).toEqual(['33333333']);
    expect(semCnpj.map(e => e.id)).toEqual(['Z']);
  });
});

describe('resumoPorRede', () => {
  it('separa por rede, deixa "Sem rede" no fim e aponta certificado sem empresa', () => {
    const { redes, orfaos } = resumoPorRede(
      [emp('S', C), emp('B', B, { as_rede_id: 'r2' }), emp('A', A1, { chave_api_id: 'r1', chaves_api: { nome: 'Rede Z' } })],
      [{ id: 'r2', nome: 'Rede B' }],
      [{ raiz: '11111111', validade: em(10) }, { raiz: '99999999', validade: em(10) }],
      AGORA,
    );
    expect(redes.map(r => [r.id, r.nome, r.contagem.vencendo, r.contagem.sem])).toEqual([
      ['as:r2', 'Rede B', 0, 1], ['wb:r1', 'Rede Z', 1, 0], ['', 'Sem rede', 0, 1],
    ]);
    expect(orfaos.map(c => c.raiz)).toEqual(['99999999']);
  });
});

describe('certificadoDeOutraEmpresa', () => {
  it('só avisa quando o arquivo é de outra raiz', () => {
    const cs = [emp('Beta', B)];
    expect(certificadoDeOutraEmpresa('11111111', '11111111', cs)).toBeNull();
    expect(certificadoDeOutraEmpresa('11111111', '22222222', cs)).toBe('Beta');
    expect(certificadoDeOutraEmpresa('11111111', '99999999', cs)).toBe('');
  });
});
