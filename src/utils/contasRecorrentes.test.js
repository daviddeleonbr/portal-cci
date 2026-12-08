import { describe, expect, it } from 'vitest';
import { datasDaConta, lembretesDoDia, montarOcorrencias, validarRecorrente } from './contasRecorrentes';

const conta = (extra) => ({
  id: 'r1', cliente_id: 'c1', descricao: 'Aluguel', frequencia: 'dias_mes', dias_mes: [5, 20],
  dias_semana: [], dias_ano: [], antecedencia_dias: 3, ativo: true, inicio: '2026-01-01', ...extra,
});

describe('contas recorrentes — datas', () => {
  it('dias do mês, inclusive 31 em mês curto (vai para o último dia)', () => {
    expect(datasDaConta(conta(), '2026-12-01', '2026-12-31')).toEqual(['2026-12-05', '2026-12-20']);
    expect(datasDaConta(conta({ dias_mes: [31] }), '2027-02-01', '2027-02-28')).toEqual(['2027-02-28']);
  });
  it('dias da semana (isodow) e datas no ano', () => {
    expect(datasDaConta(conta({ frequencia: 'dias_semana', dias_semana: [1] }), '2026-12-07', '2026-12-20')).toEqual(['2026-12-07', '2026-12-14']);
    expect(datasDaConta(conta({ frequencia: 'dias_ano', dias_ano: ['01-15'] }), '2026-12-01', '2027-02-01')).toEqual(['2027-01-15']);
  });
  it('não gera antes do início', () => {
    expect(datasDaConta(conta({ inicio: '2026-12-10' }), '2026-12-01', '2026-12-31')).toEqual(['2026-12-20']);
  });
});

describe('contas recorrentes — ocorrências e lembretes', () => {
  const hoje = '2026-12-07';
  const lanc = [{ recorrente_id: 'r1', vencimento: '2026-12-05', situacao: 'lancado', valor: 1500 }];
  const ocs = montarOcorrencias([conta({ valor_previsto: 1400 })], lanc, '2026-12-01', '2026-12-31', hoje);

  it('situação, atraso, lembrarDe e valor (lançado > previsto)', () => {
    expect(ocs.map(o => [o.data, o.situacao, o.atrasada, o.lembrarDe, o.valor])).toEqual([
      ['2026-12-05', 'lancado', false, '2026-12-02', 1500],
      ['2026-12-20', 'pendente', false, '2026-12-17', 1400],
    ]);
  });
  it('vencimento em fim de semana vai para o próximo dia útil', () => {
    const o = montarOcorrencias([conta({ dias_mes: [6] })], [], '2026-12-01', '2026-12-31', hoje)[0];
    expect([o.data, o.vencimentoEfetivo]).toEqual(['2026-12-06', '2026-12-07']); // domingo → segunda
  });
  it('lembretes do dia: só pendentes cuja antecedência já começou (inclui atrasadas)', () => {
    const atrasada = montarOcorrencias([conta({ dias_mes: [3] })], [], '2026-12-01', '2026-12-31', hoje);
    expect(lembretesDoDia(atrasada, hoje).map(o => [o.data, o.atrasada])).toEqual([['2026-12-03', true]]);
    expect(lembretesDoDia(ocs, '2026-12-16')).toHaveLength(0);
    expect(lembretesDoDia(ocs, '2026-12-17').map(o => o.data)).toEqual(['2026-12-20']);
  });
  it('conta inativa não gera nova ocorrência, mas mantém as marcadas', () => {
    const r = montarOcorrencias([conta({ ativo: false })], lanc, '2026-12-01', '2026-12-31', hoje);
    expect(r.map(o => o.data)).toEqual(['2026-12-05']);
  });
});

describe('contas recorrentes — validação', () => {
  it('exige empresa, descrição e dia; aceita conta válida', () => {
    expect(validarRecorrente(conta({ cliente_id: '' }))).toMatch(/empresa/);
    expect(validarRecorrente(conta({ descricao: '  ' }))).toMatch(/descrição/);
    expect(validarRecorrente(conta({ dias_mes: [] }))).toMatch(/dia do mês/);
    expect(validarRecorrente(conta({ frequencia: 'dias_ano', dias_ano: ['13-01'] }))).toMatch(/inválida/);
    expect(validarRecorrente(conta({ antecedencia_dias: 40 }))).toMatch(/Antecedência/);
    expect(validarRecorrente(conta())).toBeNull();
  });
});
