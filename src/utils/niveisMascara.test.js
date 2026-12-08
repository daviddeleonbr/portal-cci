import { describe, expect, it } from 'vitest';
import { niveisDisponiveis, gruposAbertosNoNivel, nivelDoExpandido } from './niveisMascara';

// Receita (0) > Revenda (1) > Combustível (2); Despesas (0) > Pessoal (1); = Resultado (calc)
const grupos = [
  { id: 'r', parent_id: null, tipo: 'grupo' },
  { id: 'rv', parent_id: 'r', tipo: 'grupo' },
  { id: 'cb', parent_id: 'rv', tipo: 'grupo' },
  { id: 'd', parent_id: null, tipo: 'grupo' },
  { id: 'p', parent_id: 'd', tipo: 'grupo' },
  { id: 'res', parent_id: null, tipo: 'resultado' },
];

describe('niveisMascara', () => {
  it('lista os níveis pela profundidade da máscara', () => {
    expect(niveisDisponiveis(grupos)).toEqual([1, 2, 3]);
  });
  it('abre os grupos acima do nível escolhido', () => {
    expect([...gruposAbertosNoNivel(grupos, 1)]).toEqual([]);
    expect([...gruposAbertosNoNivel(grupos, 2)].sort()).toEqual(['d', 'r']);
    expect([...gruposAbertosNoNivel(grupos, 3)].sort()).toEqual(['d', 'p', 'r', 'rv']);
    expect([...gruposAbertosNoNivel(grupos, 'contas')].sort()).toEqual(['cb', 'd', 'p', 'r', 'rv']);
  });
  it('reconhece o nível do que está aberto', () => {
    expect(nivelDoExpandido(grupos, new Set())).toBe(1);
    expect(nivelDoExpandido(grupos, new Set(['r', 'd']))).toBe(2);
    expect(nivelDoExpandido(grupos, new Set(['r', 'd', 'rv', 'p', 'cb']))).toBe('contas');
    expect(nivelDoExpandido(grupos, new Set(['r']))).toBeNull();
  });
});
