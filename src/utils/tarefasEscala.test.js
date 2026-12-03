import { describe, it, expect } from 'vitest';
import { posicaoNaEscala, ancoraDaEscala, recorrenciaNoDia, descreverRecorrencia } from './tarefas';

// Escala de trabalho (migration 250) — mesma regra de cci_rotina_no_dia.
const dia = (ymd) => new Date(`${ymd}T00:00:00`);
const escala = (trabalho, folga, ancora) => ({ frequencia: 'escala', escala_trabalho: trabalho, escala_folga: folga, escala_ancora: ancora });

describe('escala de trabalho', () => {
  it('âncora = início − posição no ciclo', () => {
    expect(ancoraDaEscala('2026-12-03', 0)).toBe('2026-12-03');
    expect(ancoraDaEscala('2026-12-03', 1)).toBe('2026-12-02');
    expect(ancoraDaEscala('2026-03-01', 1)).toBe('2026-02-28');
  });

  it('4×4: 4 dias de trabalho, 4 de folga, repetindo', () => {
    const r = escala(4, 4, '2026-12-01');
    const trab = Array.from({ length: 12 }, (_, i) => recorrenciaNoDia(r, new Date(2026, 11, 1 + i)));
    expect(trab).toEqual([true, true, true, true, false, false, false, false, true, true, true, true]);
  });

  it('começando no 2º dia de trabalho gera só os dias que faltam do bloco', () => {
    const ancora = ancoraDaEscala('2026-12-03', 1); // já trabalhou ontem
    const r = escala(2, 1, ancora);
    expect(recorrenciaNoDia(r, dia('2026-12-03'))).toBe(true);  // 2º dia de trabalho
    expect(recorrenciaNoDia(r, dia('2026-12-04'))).toBe(false); // folga
    expect(recorrenciaNoDia(r, dia('2026-12-05'))).toBe(true);  // novo bloco
  });

  it('posição é positiva mesmo antes da âncora', () => {
    expect(posicaoNaEscala('2026-12-10', dia('2026-12-09'), 1, 1)).toBe(1);
    expect(posicaoNaEscala('2026-12-10', dia('2026-12-08'), 1, 1)).toBe(0);
  });

  it('escala incompleta não gera', () => {
    expect(recorrenciaNoDia({ frequencia: 'escala', escala_trabalho: 4, escala_folga: null, escala_ancora: '2026-12-01' }, dia('2026-12-01'))).toBe(false);
  });

  it('descrição', () => {
    expect(descreverRecorrencia(escala(4, 4, '2026-12-01'))).toBe('Escala 4×4 (trabalha 4 dias, folga 4)');
    expect(descreverRecorrencia(escala(1, 1, '2026-12-01'))).toBe('Escala 1×1 (trabalha 1 dia, folga 1)');
  });
});
