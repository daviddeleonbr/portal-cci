import { describe, expect, it } from 'vitest';
import { alternarNoMapa, filtrarPorEtiqueta } from './etiquetasNfse';

const notas = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
const mapa = new Map([['a', new Set(['lancado'])], ['b', new Set(['lancado', 'sem-boleto'])]]);
const ids = (l) => l.map(n => n.id);

describe('filtrarPorEtiqueta', () => {
  it('sem filtro devolve todas', () => {
    expect(ids(filtrarPorEtiqueta(notas, mapa, ''))).toEqual(['a', 'b', 'c']);
  });
  it('"sem" devolve as notas sem nenhuma etiqueta', () => {
    expect(ids(filtrarPorEtiqueta(notas, mapa, 'sem'))).toEqual(['c']);
  });
  it('"com:" devolve as notas com a etiqueta', () => {
    expect(ids(filtrarPorEtiqueta(notas, mapa, 'com:sem-boleto'))).toEqual(['b']);
  });
  it('"nao:" devolve as notas que ainda não têm a etiqueta', () => {
    expect(ids(filtrarPorEtiqueta(notas, mapa, 'nao:lancado'))).toEqual(['c']);
  });
});

describe('alternarNoMapa', () => {
  it('liga e desliga sem mexer no mapa original', () => {
    const ligado = alternarNoMapa(mapa, 'c', 'pago', true);
    expect([...ligado.get('c')]).toEqual(['pago']);
    expect(mapa.has('c')).toBe(false);
    const desligado = alternarNoMapa(ligado, 'a', 'lancado', false);
    expect(desligado.has('a')).toBe(false);
    expect(mapa.get('a').has('lancado')).toBe(true);
  });
});
