import { describe, it, expect } from 'vitest';
import {
  tipoCartao, criarClassificador, taxaPct, agregarLiquidados, serieMensalPorTipo,
  serieDiariaPorTipo, ultimos12Meses, mesesFaltando, blocosDeMeses, agregarAbertos, abertosWebposto,
} from './cartoesPainel';

describe('tipoCartao', () => {
  it('usa a modalidade cadastrada antes do nome', () => {
    expect(tipoCartao({ modalidade: 'Débito à Vista', nome: 'ELO CREDITO' })).toBe('debito');
    expect(tipoCartao({ modalidade: 'Crédito à Vista' })).toBe('credito');
    expect(tipoCartao({ modalidade: 'Parcelado Loja' })).toBe('credito');
    expect(tipoCartao({ modalidade: 'Pré-Pago Crédito' })).toBe('credito');
    expect(tipoCartao({ modalidade: 'Vale Alimentação' })).toBe('beneficio');
    expect(tipoCartao({ modalidade: 'Cartão de benefícios' })).toBe('beneficio');
    expect(tipoCartao({ modalidade: 'Carteira digital' })).toBe('carteira');
    expect(tipoCartao({ modalidade: 'PIX' })).toBe('pix');
  });
  it('sem modalidade, deduz pelo nome; frota manda', () => {
    expect(tipoCartao({ nome: 'VISA DEBITO (GETNET)' })).toBe('debito');
    expect(tipoCartao({ nome: 'MASTERCARD CREDITO (CIELO)' })).toBe('credito');
    expect(tipoCartao({ nome: 'PIX GETNET' })).toBe('pix');
    expect(tipoCartao({ nome: 'MAESTRO (GETNET)' })).toBe('debito');
    expect(tipoCartao({ nome: 'SOUTAG', frota: true })).toBe('frota');
    expect(tipoCartao({ nome: 'AMERICAN EXPRESS' })).toBe('outros');
  });
});

describe('criarClassificador', () => {
  it('Webposto: modalidade e frota da administradora; avisa quando saiu do nome', () => {
    const c = criarClassificador({ administradoras: [
      { administradora_codigo: 10, descricao: 'ELO', modalidade: 'Débito à Vista' },
      { administradora_codigo: 11, descricao: 'SOUTAG', frota: true },
    ] });
    expect(c(10)).toEqual({ tipo: 'debito', nome: 'ELO', porNome: false });
    expect(c('11').tipo).toBe('frota');
    expect(c(99, 'VISA CREDITO')).toEqual({ tipo: 'credito', nome: 'VISA CREDITO', porNome: true });
  });
  it('Autosystem: modalidade da conta de cartão', () => {
    const c = criarClassificador({ contasCartao: [{ codigo: '1.3.01.2', nome: 'CIELO', modalidade: 'Crédito à Vista' }] });
    expect(c('1.3.01.2').tipo).toBe('credito');
  });
});

describe('taxaPct', () => {
  it('é taxa ÷ bruto', () => {
    expect(taxaPct(2, 100)).toBeCloseTo(2);
    expect(taxaPct(1, 0)).toBeNull();
  });
});

const classif = criarClassificador({ administradoras: [
  { administradora_codigo: 1, descricao: 'VISA CRED', modalidade: 'Crédito à Vista' },
  { administradora_codigo: 2, descricao: 'VISA DEB', modalidade: 'Débito à Vista' },
] });

describe('agregarLiquidados', () => {
  it('soma por tipo e cartão, com taxa ÷ bruto e dias ordenados', () => {
    const r = agregarLiquidados([
      { data: '2026-11-02', cartao: '1', bruto: 100, taxa: 3, liquido: 97, ajuste: 0, qtd: 1 },
      { data: '2026-11-01', cartao: '1', bruto: 100, taxa: 2, liquido: 98, ajuste: 0, qtd: 1 },
      { data: '2026-11-01', cartao: '2', bruto: 200, taxa: 2, liquido: 198, ajuste: 0, qtd: 2 },
    ], classif);
    expect(r.tipos.map(t => t.tipo)).toEqual(['credito', 'debito']);
    expect(r.tipos[0].bruto).toBe(200);
    expect(r.tipos[0].taxaPct).toBeCloseTo(2.5);
    expect(r.tipos[0].cartoes[0].dias.map(d => d.data)).toEqual(['2026-11-01', '2026-11-02']);
    expect(r.totais.taxaPct).toBeCloseTo(7 / 400 * 100);
  });
});

describe('séries', () => {
  it('ultimos12Meses termina no mês pedido', () => {
    const m = ultimos12Meses('2026-11-01');
    expect(m).toHaveLength(12);
    expect(m[0]).toBe('2025-12-01');
    expect(m[11]).toBe('2026-11-01');
  });
  it('serieMensalPorTipo: só tipos com movimento, nulo no mês sem dado', () => {
    const { pontos, tipos } = serieMensalPorTipo([
      { mes: '2026-11-01', cartao: '1', bruto: 100, taxa: 3 },
      { mes: '2026-10-01', cartao: '1', bruto: 100, taxa: 2 },
    ], classif, '2026-11-01');
    expect(tipos).toEqual(['credito']);
    expect(pontos[11].credito).toBeCloseTo(3);
    expect(pontos[10].credito).toBeCloseTo(2);
    expect(pontos[0].credito).toBeNull();
  });
  it('serieDiariaPorTipo respeita os cartões marcados', () => {
    const dias = [
      { data: '2026-11-01', cartao: '1', bruto: 100, taxa: 3 },
      { data: '2026-11-01', cartao: '2', bruto: 100, taxa: 1 },
    ];
    expect(serieDiariaPorTipo(dias, classif, new Set(['2'])).tipos).toEqual(['debito']);
    expect(serieDiariaPorTipo(dias, classif).tipos).toEqual(['credito', 'debito']);
  });
});

describe('importação', () => {
  it('mesesFaltando: mês falta se alguma empresa não tem', () => {
    const imp = ultimos12Meses('2026-11-01').map(mes => ({ empresa_codigo: 1, mes }));
    imp.push({ empresa_codigo: 2, mes: '2026-11-01' });
    expect(mesesFaltando(imp, [1], '2026-11-01')).toEqual([]);
    expect(mesesFaltando(imp, [1, 2], '2026-11-01')).toHaveLength(11);
  });
  it('blocosDeMeses: junta seguidos, quebra no máximo e corta no limite', () => {
    expect(blocosDeMeses(['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-06-01'], '2026-06-10', 3)).toEqual([
      { de: '2026-01-01', ate: '2026-03-31' },
      { de: '2026-04-01', ate: '2026-04-30' },
      { de: '2026-06-01', ate: '2026-06-10' },
    ]);
  });
});

describe('em aberto', () => {
  it('agregarAbertos: totais (atraso, hoje, a vencer), tipo › cartão e próximas datas', () => {
    const r = agregarAbertos({
      vencer: [
        { cartao: '1', vencto: '2026-12-09', valor: 50, qtd: 1 },
        { cartao: '1', vencto: '2026-12-10', valor: 30, qtd: 1 },
        { cartao: '2', vencto: '2026-12-11', valor: 20, qtd: 2 },
      ],
      atraso: [{ cartao: '2', valor: 70, qtd: 3 }],
      detalhe: [{ cartao: '2', vencto: '2026-12-01', valor: 70, documento: 'Aut. 1' }],
    }, classif, '2026-12-09');
    expect(r.totais).toMatchObject({ atraso: 70, hoje: 50, aVencer: 50, qtdAVencer: 3 });
    expect(r.emAtraso[0]).toMatchObject({ tipo: 'debito', valor: 70 });
    expect(r.emAtraso[0].cartoes[0].titulos).toHaveLength(1);
    expect(r.aVencer.datas).toEqual(['2026-12-09', '2026-12-10', '2026-12-11']);
    expect(r.aVencer.totalPorData['2026-12-10']).toBe(30);
  });
  it('abertosWebposto: separa vencidos e a vencer, ignora baixados', () => {
    const r = abertosWebposto([
      { administradoraCodigo: 1, vencimento: '2026-12-01', valor: 10, autorizacao: '123', pendente: true },
      { administradoraCodigo: 1, vencimento: '2026-12-10', valor: 5 },
      { administradoraCodigo: 1, vencimento: '2026-12-10', valor: 5 },
      { administradoraCodigo: 2, vencimento: '2026-12-01', valor: 99, pendente: false },
    ], '2026-12-09');
    expect(r.atraso).toEqual([{ cartao: '1', nome: '', valor: 10, qtd: 1 }]);
    expect(r.vencer).toEqual([{ cartao: '1', nome: '', vencto: '2026-12-10', valor: 10, qtd: 2 }]);
    expect(r.detalhe[0].documento).toBe('Aut. 123');
  });
});
