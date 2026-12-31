import { describe, it, expect } from 'vitest';
import {
  esperaDesde, conjuntoCombustivel, prazoDiasDaNota, prazoDaNota, notaNaFila, resumoFila, resumoPorRede, temPendencia, ordenarNotas, hojeBR,
} from './nfFilaCci';

const AGORA = Date.parse('2026-12-31T15:00:00-03:00');
const HOJE = '2026-12-31';
const cli = { id: 'e1', nome: 'Posto B', as_rede_id: 'r1', estado: 'MG' };
const nota = (o = {}) => ({
  id: 'n', status_portal: 'enviada', situacao_manifestacao: 0, cliente: cli, data_emissao: '2026-12-20',
  cnpj_fornecedor: '11.222.333/0001-44', chave_documento: `31${'0'.repeat(42)}`, enviada_em: '2026-12-30T10:00:00-03:00', ...o,
});
const comb = conjuntoCombustivel([{ as_rede_id: 'r1', cnpj_raiz: '11222333' }]);
const comPrazo = (o) => { const n = nota(o); return { ...n, prazoInfo: prazoDaNota(n, null, HOJE) }; };

describe('tempo de espera', () => {
  it('horas no mesmo dia, dias de calendário depois', () => {
    expect(esperaDesde('2026-12-31T14:59:50-03:00', AGORA)).toMatchObject({ texto: 'agora', nivel: 'hoje' });
    expect(esperaDesde('2026-12-31T14:20:00-03:00', AGORA).texto).toBe('40 min');
    expect(esperaDesde('2026-12-31T09:00:00-03:00', AGORA).texto).toBe('6 h');
    expect(esperaDesde('2026-12-30T23:50:00-03:00', AGORA)).toMatchObject({ texto: '1 dia', nivel: 'atencao' });
    expect(esperaDesde('2026-12-29T09:00:00-03:00', AGORA).nivel).toBe('atencao');
    expect(esperaDesde('2026-12-28T23:00:00-03:00', AGORA)).toMatchObject({ dias: 3, nivel: 'atrasada' });
    expect(esperaDesde(null, AGORA)).toBeNull();
  });
  it('o dia vira à meia-noite de Brasília', () => {
    expect(hojeBR(Date.parse('2027-01-01T01:00:00Z'))).toBe('2026-12-31');
  });
});

describe('prazo legal da nota', () => {
  it('90 dias; combustível 20 no mesmo estado e 35 de outro', () => {
    expect(prazoDiasDaNota(nota(), new Set())).toBe(90);
    expect(prazoDiasDaNota(nota(), comb)).toBe(20);
    expect(prazoDiasDaNota(nota({ chave_documento: `35${'0'.repeat(42)}` }), comb)).toBe(35);
    expect(prazoDiasDaNota(nota({ cliente: { ...cli, estado: null }, chave_documento: `35${'0'.repeat(42)}` }), comb)).toBe(20);
    // o mesmo fornecedor em outra rede não é combustível
    expect(prazoDiasDaNota(nota({ cliente: { ...cli, as_rede_id: 'r2' } }), comb)).toBe(90);
  });
  it('data, dias que faltam e nível', () => {
    expect(prazoDaNota(nota(), comb, HOJE)).toMatchObject({ prazo: '2027-01-09', dias: 9, nivel: 'ok', titulo: 'Manifestar até 09/01', falta: 'faltam 9 dias', combustivel: true });
    expect(prazoDaNota(nota({ data_emissao: '2026-10-07' }), null, HOJE)).toMatchObject({ dias: 5, nivel: 'perto' });
    expect(prazoDaNota(nota({ data_emissao: '2026-10-03' }), null, HOJE)).toMatchObject({ dias: 1, nivel: 'urgente', falta: 'vence amanhã' });
    expect(prazoDaNota(nota({ data_emissao: '2026-10-01' }), null, HOJE)).toMatchObject({ dias: -1, nivel: 'vencido', titulo: 'Venceu em 30/12' });
  });
  it('sem prazo: já manifestada, lançada ou sem emissão', () => {
    expect(prazoDaNota(nota({ situacao_manifestacao: 1 }), null, HOJE)).toBeNull();
    expect(prazoDaNota(nota({ sefaz: { confirmacao_em: '2026-12-30' } }), null, HOJE)).toBeNull();
    expect(prazoDaNota(nota({ status_portal: 'lancada' }), null, HOJE)).toBeNull();
    expect(prazoDaNota(nota({ data_emissao: null }), null, HOJE)).toBeNull();
  });
});

describe('filas e resumos', () => {
  const notas = [
    comPrazo({ id: '1' }),
    comPrazo({ id: '2', enviada_em: '2026-12-27T10:00:00-03:00', data_emissao: '2026-10-05' }),
    comPrazo({ id: '3', lancamento_iniciado_por: 'eu' }),
    comPrazo({ id: '4', status_portal: 'pendente', data_emissao: '2026-08-01' }),
    comPrazo({ id: '5', status_portal: 'pendente', situacao_manifestacao: 1 }),
    comPrazo({ id: '6', status_portal: 'pendente', situacao_manifestacao: null, data_emissao: '2026-10-05' }),
  ];
  it('cada nota na sua fila, e as de prazo à parte', () => {
    expect(resumoFila(notas, 'eu')).toMatchObject({
      aguardando: 2, em_lancamento: 1, cobrar: 2, prazo: 2, vencidas: 1, comVoce: 1, maisAntiga: '2026-12-27T10:00:00-03:00',
    });
    expect(notaNaFila(notas[4], 'cobrar')).toBe(false);
  });
  it('agrupa por rede, com empresa sem nota em dia', () => {
    const r = resumoPorRede(notas, [cli, { id: 'e0', nome: 'Posto A', as_rede_id: 'r1' }, { id: 'e9', nome: 'X', chave_api_id: 'w' }],
      new Map([['as:r1', 'Zeta'], ['wp:w', 'Alfa']]));
    expect(r.map(x => [x.nome, x.aguardando])).toEqual([['Alfa', 0], ['Zeta', 2]]);
    expect(r[1].empresas.map(e => [e.nome, e.aguardando, e.em_lancamento, e.cobrar, e.prazo, temPendencia(e)]))
      .toEqual([['Posto A', 0, 0, 0, 0, false], ['Posto B', 2, 1, 2, 2, true]]);
  });
  it('ordena por espera e por prazo, sem data no fim', () => {
    const l = [...notas.slice(0, 2), comPrazo({ id: 's', enviada_em: null, data_emissao: null })];
    expect(ordenarNotas(l, 'antigas', 'enviada_em').map(n => n.id)).toEqual(['2', '1', 's']);
    expect(ordenarNotas(l, 'recentes', 'enviada_em').map(n => n.id)).toEqual(['1', '2', 's']);
    expect(ordenarNotas(l, 'prazo').map(n => n.id)).toEqual(['2', '1', 's']);
  });
});
