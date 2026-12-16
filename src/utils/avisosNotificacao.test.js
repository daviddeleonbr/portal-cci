import { describe, expect, it } from 'vitest';
import { separarNovas } from './avisosNotificacao';

const n = (id, hora, lida = false) => ({ id, created_at: `2026-12-16T${hora}:00+00:00`, lida_em: lida ? '2026-12-16T12:00:00+00:00' : null });
const ids = (l) => l.map(x => x.id);

describe('separarNovas', () => {
  it('1ª conferência não avisa o que já existia', () => {
    expect(separarNovas(null, [n('b', '10:00'), n('a', '09:00')]).novas).toEqual([]);
  });

  it('avisa uma vez só, na ordem de chegada, e ignora as já lidas', () => {
    let r = separarNovas(null, [n('a', '09:00')]);
    const lista = [n('d', '10:02'), n('c', '10:01', true), n('b', '10:00'), n('a', '09:00')];
    r = separarNovas(r.conhecidas, lista);
    expect(ids(r.novas)).toEqual(['b', 'd']);
    expect(separarNovas(r.conhecidas, lista).novas).toEqual([]);
  });

  it('quem não tinha nenhuma recebe aviso da primeira', () => {
    const r = separarNovas(null, []);
    expect(ids(separarNovas(r.conhecidas, [n('a', '09:00')]).novas)).toEqual(['a']);
  });

  it('antiga que volta para a lista (outra foi apagada) não vira aviso', () => {
    const r = separarNovas(null, [n('c', '10:00'), n('b', '09:00')]);
    expect(separarNovas(r.conhecidas, [n('c', '10:00'), n('a', '08:00')]).novas).toEqual([]);
  });
});
