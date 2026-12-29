import { describe, expect, it } from 'vitest';
import { MODOS_MENU, classesModoMenu } from './modoMenu';

describe('modos do menu', () => {
  it('todo modo devolve o mesmo conjunto de classes', () => {
    const chaves = Object.keys(classesModoMenu('hover')).sort();
    MODOS_MENU.forEach(m => expect(Object.keys(classesModoMenu(m.k)).sort()).toEqual(chaves));
  });
  it('"Menu no topo" esconde a barra só no desktop (a gaveta do celular continua)', () => {
    expect(MODOS_MENU.map(m => m.k)).toContain('topo');
    expect(classesModoMenu('topo').aside).toBe('lg:hidden');
  });
});
