import { describe, it, expect } from 'vitest';
import {
  periodoDaCompetencia, mesDaCompetencia, competenciaFechada, diasEntre, intersecao, calcularDemonstrativo, linhasNotas, situacaoNota, divisaoTitulos,
} from './cobrancaBpo';

const termo = {
  data_inicio: '2026-11-01', data_fim: null, dia_fim_periodo: 20,
  parcela_fixa: [{ descricao: 'Conciliação de caixas', valor: 900 }],
  preco_conta: 160, preco_conta_automatica: 80, preco_nota: 5,
};
const conta = (id, tipo, de = '2026-11-01', ate = null) => ({ id, banco: 'Banco ' + id, agencia: '1', conta: String(id), tipo, data_inicio: de, data_fim: ate });
const notas = (n, data = '2027-01-05', extra = {}) => Array.from({ length: n }, (_, i) => ({
  id: 'n' + i, chave_documento: '3'.repeat(25) + String(i + 1).padStart(9, '0') + '1'.repeat(10), razao_social_fornecedor: 'Forn', cnpj_fornecedor: '1',
  valor: 10, data_emissao: '2027-01-02', data_lancamento: data, excluida: false, lancado_por: 'CARLA CCI', da_cci: true, ...extra,
}));

describe('períodos', () => {
  it('período de apuração: do dia 21 do mês anterior ao dia 20 da competência', () => {
    expect(periodoDaCompetencia('2027-01', 20)).toEqual({ de: '2026-12-21', ate: '2027-01-20', dias: 31 });
    expect(periodoDaCompetencia('2027-03', 20)).toEqual({ de: '2027-02-21', ate: '2027-03-20', dias: 28 });
    expect(periodoDaCompetencia('2027-01', 25)).toEqual({ de: '2026-12-26', ate: '2027-01-25', dias: 31 });
    expect(() => periodoDaCompetencia('2027-13')).toThrow();
  });
  it('mês civil e dias', () => {
    expect(mesDaCompetencia('2027-02')).toEqual({ de: '2027-02-01', ate: '2027-02-28', dias: 28 });
    expect(diasEntre('2027-01-11', '2027-01-20')).toBe(10);
    expect(diasEntre('2027-01-20', '2027-01-11')).toBe(0);
  });
  it('interseção com fim em aberto', () => {
    expect(intersecao('2027-01-11', null, '2026-12-21', '2027-01-20')).toEqual({ de: '2027-01-11', ate: '2027-01-20', dias: 10 });
    expect(intersecao('2027-02-01', null, '2026-12-21', '2027-01-20')).toBeNull();
    expect(intersecao('2026-01-01', '2026-12-20', '2026-12-21', '2027-01-20')).toBeNull();
  });
  it('competência do último período fechado', () => {
    expect(competenciaFechada('2026-12-22', 20)).toBe('2026-12');
    expect(competenciaFechada('2026-12-20', 20)).toBe('2026-11');
    expect(competenciaFechada('2027-01-05', 20)).toBe('2026-12');
  });
});

describe('calcularDemonstrativo', () => {
  it('exemplo do contrato da conveniência: 2 contas e 100 notas = R$ 1.720,00', () => {
    const d = calcularDemonstrativo({ termo, contas: [conta(1, 'corrente'), conta(2, 'aplicacao')], notas: notas(100), competencia: '2027-01' });
    expect(d.fixa.total).toBe(900);
    expect(d.total_contas).toBe(320);
    expect(d.notas).toMatchObject({ quantidade: 100, preco: 5, total: 500 });
    expect(d.total).toBe(1720);
    expect(d.avisos).toEqual([]);
  });
  it('aplicação automática é cobrada pelo preço próprio (metade)', () => {
    const d = calcularDemonstrativo({ termo, contas: [conta(1, 'corrente'), conta(2, 'automatica')], notas: [], competencia: '2027-01' });
    expect(d.contas.map(c => c.valor)).toEqual([160, 80]);
    expect(d.total).toBe(1140);
  });
  it('mês de início: fixa e contas proporcionais ao mês civil', () => {
    const t = { ...termo, data_inicio: '2027-01-11' };
    const d = calcularDemonstrativo({ termo: t, contas: [conta(1, 'corrente', '2027-01-11')], notas: notas(3, '2027-01-12').concat(notas(2, '2027-01-05')), competencia: '2027-01' });
    expect(d.fixa).toMatchObject({ dias_servico: 21, dias_mes: 31, proporcional: true, total: 609.68 });   // 900 × 21/31
    expect(d.contas[0]).toMatchObject({ dias: 21, dias_mes: 31, proporcional: true, valor: 108.39 });     // 11 a 31/01 = 160 × 21/31
    expect(d.notas.quantidade).toBe(3);                                                                       // as de 05/01 são de antes do início
    expect(d.total).toBe(733.07);                                                                             // 609,68 + 108,39 + 3 × 5
  });
  it('contas usam o mês civil, não o período de apuração (dia de fim não vale para contas)', () => {
    const d = calcularDemonstrativo({
      termo, competencia: '2027-01', notas: [],
      contas: [
        conta(1, 'corrente', '2026-11-01', '2027-01-04'),  // encerrada em 04/01 → 4 dias de 31
        conta(2, 'corrente', '2027-02-01'),                // abre depois do mês
        conta(3, 'corrente', '2026-11-01', '2026-12-20'),  // encerrada antes do mês
        conta(4, 'corrente', '2027-01-25'),                // aberta depois do dia de fim (20): entra no mês
        conta(5, 'corrente', '2026-11-01', '2026-12-28'),  // só no período de apuração (21/12 em diante): fica fora
      ],
    });
    expect(d.contas.map(c => c.id)).toEqual([1, 4]);
    expect(d.contas[0]).toMatchObject({ id: 1, de: '2027-01-01', ate: '2027-01-04', dias: 4, dias_mes: 31, valor: 20.65 });  // 160 × 4/31
    expect(d.contas[1]).toMatchObject({ id: 4, dias: 7, valor: 36.13 });                                                    // 25 a 31/01
  });
  it('nota excluída não é cobrada e fica listada à parte', () => {
    const lista = notas(4).map((n, i) => (i === 0 ? { ...n, excluida: true, motivo_exclusao: 'Relançamento' } : n));
    const d = calcularDemonstrativo({ termo, contas: [conta(1, 'corrente')], notas: lista, competencia: '2027-01' });
    expect(d.notas.quantidade).toBe(3);
    expect(d.notas.excluidas).toHaveLength(1);
    expect(d.notas.excluidas[0]).toMatchObject({ fora: 'excluida', motivo_exclusao: 'Relançamento' });
  });
  it('só cobra nota lançada por usuário da CCI; as outras ficam fora com o motivo', () => {
    const lista = [
      ...notas(3),
      ...notas(2, '2027-01-06', { da_cci: false, lancado_por: 'MARCOS ALICIO' }).map((n, i) => ({ ...n, id: 'c' + i })),
      ...notas(1, '2027-01-07', { da_cci: false, lancado_por: null }).map(n => ({ ...n, id: 's0' })),
      ...notas(1, '2027-01-08', { excluida: true, motivo_exclusao: 'Duplicada' }).map(n => ({ ...n, id: 'x0' })),
    ];
    const d = calcularDemonstrativo({ termo, contas: [conta(1, 'corrente')], notas: lista, competencia: '2027-01' });
    expect(d.notas).toMatchObject({ quantidade: 3, total: 15, nao_cci: 2, sem_usuario: 1 });
    expect(d.notas.lista.every(n => n.lancado_por === 'CARLA CCI' && !n.fora)).toBe(true);
    expect(d.notas.excluidas.map(n => n.fora)).toEqual(['nao_cci', 'nao_cci', 'sem_usuario', 'excluida']);
    expect(d.notas.excluidas[0].motivo_exclusao).toBe('lançada por MARCOS ALICIO, que não é usuário da CCI');
    expect(d.total).toBe(900 + 160 + 15);
    expect(d.avisos.some(a => a.includes('1 nota(s) sem quem lançou'))).toBe(true);
  });
  it('avisa quando nenhuma nota do período é de usuário da CCI', () => {
    const d = calcularDemonstrativo({ termo, contas: [conta(1, 'corrente')], notas: notas(2, '2027-01-05', { da_cci: false, lancado_por: 'RENATA' }), competencia: '2027-01' });
    expect(d.notas.quantidade).toBe(0);
    expect(d.avisos.some(a => a.includes('Nenhuma nota do período foi lançada por usuário da CCI'))).toBe(true);
  });
  it('avisa sem contas e sem dias de serviço; exige termos', () => {
    const d = calcularDemonstrativo({ termo: { ...termo, data_inicio: '2027-03-01' }, contas: [], notas: notas(2), competencia: '2027-01' });
    expect(d.total).toBe(0);
    expect(d.avisos).toHaveLength(2);
    expect(() => calcularDemonstrativo({ termo: null, competencia: '2027-01' })).toThrow();
  });
});

describe('títulos sem nota', () => {
  const tit = (id, cobrar, data = '2027-01-10') => ({ id, referencia: 'R' + id, numero: 'N' + id, fornecedor: 'EDP', valor: 100, data_lancamento: data, lancado_por: 'CCI BPO', cobrar });
  it('cobra só os marcados, dentro do período, e soma no total', () => {
    const d = calcularDemonstrativo({
      termo: { ...termo, preco_titulo: 3 }, contas: [], notas: [], competencia: '2027-01',
      titulos: [tit(1, true), tit(2, true), tit(3, false), tit(4, true, '2027-01-25')],
    });
    expect(d.titulos).toMatchObject({ quantidade: 2, preco: 3, total: 6 });
    expect(d.titulos.nao_cobrados.map(t => t.id)).toEqual([3]);
    expect(d.total).toBe(900 + 6);
  });
  it('avisa título marcado com preço zerado; sem títulos, total sem mudança', () => {
    const d = calcularDemonstrativo({ termo, contas: [], notas: [], competencia: '2027-01', titulos: [tit(1, true)] });
    expect(d.titulos.total).toBe(0);
    expect(d.avisos.some(a => a.includes('preço por título está zerado'))).toBe(true);
    expect(calcularDemonstrativo({ termo, contas: [], notas: [], competencia: '2027-01' }).titulos.quantidade).toBe(0);
  });  it('divide os cobrados em serviços (marcados) e outras contas; não cobrado não entra', () => {
    const d = calcularDemonstrativo({
      termo: { ...termo, preco_titulo: 2.5 }, contas: [], notas: [], competencia: '2027-01',
      titulos: [{ ...tit(1, true), servico: true }, { ...tit(2, true), servico: true }, tit(3, true), { ...tit(4, false), servico: true }],
    });
    expect(d.titulos.servicos).toEqual({ quantidade: 2, total: 5 });
    expect(d.titulos.outras).toEqual({ quantidade: 1, total: 2.5 });
    expect(d.titulos.total).toBe(7.5);
    expect(divisaoTitulos(d.titulos)).toEqual({ servicos: d.titulos.servicos, outras: d.titulos.outras });
  });
  it('emitido antes da marca de serviço: tudo em outras contas', () => {
    const antigo = { quantidade: 3, preco: 2, total: 6, lista: [{ id: 1 }, { id: 2 }, { id: 3 }] };
    expect(divisaoTitulos(antigo)).toEqual({ servicos: { quantidade: 0, total: 0 }, outras: { quantidade: 3, total: 6 } });
    expect(divisaoTitulos(null)).toBeNull();
  });
});

describe('situacaoNota', () => {
  it('excluída à mão vem antes de tudo; sem usuário não é cobrada', () => {
    expect(situacaoNota({ excluida: true, da_cci: true })).toBe('excluida');
    expect(situacaoNota({ da_cci: true, lancado_por: 'CARLA' })).toBe('cobrada');
    expect(situacaoNota({ da_cci: false, lancado_por: ' ' })).toBe('sem_usuario');
    expect(situacaoNota({ da_cci: false, lancado_por: 'RENATA' })).toBe('nao_cci');
  });
});

describe('linhasNotas', () => {
  it('tira o número da nota da chave de acesso', () => {
    const d = calcularDemonstrativo({ termo, contas: [], notas: notas(1), competencia: '2027-01' });
    expect(linhasNotas(d.notas.lista)[0]).toMatchObject({ numero: '1', lancamento: '05/01/2027', emissao: '02/01/2027', valor: 10 });
  });
});
