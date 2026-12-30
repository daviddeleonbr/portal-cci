import { describe, it, expect, vi } from 'vitest';
import { REPASSADORES, criarSeletor, destinosDoModo, modoDisponivel } from '../../supabase/functions/_shared/qualityDestinos.js';

const dois = [{ id: 'repassador1', ativo: true }, { id: 'repassador2', ativo: true }];
const um = [{ id: 'repassador1', ativo: true }, { id: 'repassador2', ativo: false }];

describe('destinosDoModo', () => {
  it('sem modo, modo desconhecido ou repassador não instalado = direto', () => {
    for (const m of [undefined, null, '', 'xyz', 'direto', 'repassador2']) expect(destinosDoModo(m, um)).toEqual(['direto']);
  });
  it('repassador escolhido vai só por ele', () => {
    expect(destinosDoModo('repassador1', dois)).toEqual(['repassador1']);
    expect(destinosDoModo('repassador2', dois)).toEqual(['repassador2']);
  });
  it('automático usa os instalados, na ordem, e nunca o direto', () => {
    expect(destinosDoModo('automatico', dois)).toEqual(['repassador1', 'repassador2']);
    expect(destinosDoModo('automatico', um)).toEqual(['repassador1']);
  });
});

describe('modoDisponivel', () => {
  it('automático só com dois instalados', () => {
    expect(modoDisponivel('automatico', um)).toBe(false);
    expect(modoDisponivel('automatico', dois)).toBe(true);
    expect(modoDisponivel('repassador2', um)).toBe(false);
    expect(modoDisponivel('direto', [])).toBe(true);
  });
});

describe('criarSeletor', () => {
  it('destino único não sonda', async () => {
    const sondar = vi.fn();
    const s = criarSeletor({ sondar, repassadores: dois });
    expect(await s.escolher('direto')).toBe('direto');
    expect(await s.escolher('repassador1')).toBe('repassador1');
    expect(sondar).not.toHaveBeenCalled();
  });
  it('automático: fica no 1, passa para o 2 quando o 1 cai e volta quando ele responde', async () => {
    let t = 0; let um1 = true;
    const s = criarSeletor({ sondar: async (id) => (id === 'repassador1' ? um1 : true), agora: () => t, repassadores: dois });
    expect(await s.escolher('automatico')).toBe('repassador1');
    um1 = false;
    expect(await s.escolher('automatico')).toBe('repassador1'); // ainda na validade
    s.invalidar('repassador1');                                 // uma consulta falhou
    expect(await s.escolher('automatico')).toBe('repassador2');
    um1 = true;
    expect(await s.escolher('automatico')).toBe('repassador2');
    t = 31_000;
    expect(await s.escolher('automatico')).toBe('repassador1');
  });
  it('sonda uma vez só para consultas simultâneas, e erro conta como fora', async () => {
    const sondar = vi.fn(async (id) => { if (id === 'repassador1') throw new Error('rede'); return true; });
    const s = criarSeletor({ sondar, repassadores: dois });
    expect(await Promise.all([1, 2, 3].map(() => s.escolher('automatico')))).toEqual(Array(3).fill('repassador2'));
    expect(sondar).toHaveBeenCalledTimes(2);
  });
  it('falhas atrasadas não refazem a sonda de quem já está fora', async () => {
    const sondar = vi.fn(async (id) => id !== 'repassador1');
    const s = criarSeletor({ sondar, agora: () => 0, repassadores: dois });
    await s.escolher('automatico');
    for (let i = 0; i < 5; i++) { s.invalidar('repassador1'); await s.escolher('automatico'); }
    expect(sondar).toHaveBeenCalledTimes(2);
  });
  it('todos fora: insiste no principal', async () => {
    const s = criarSeletor({ sondar: async () => false, repassadores: dois });
    expect(await s.escolher('automatico')).toBe('repassador1');
  });
});

it('os repassadores cadastrados têm rota no vercel.json', async () => {
  const { rewrites } = (await import('../../vercel.json')).default;
  for (const r of REPASSADORES) {
    expect(rewrites).toContainEqual({ source: `${r.rota}/:path*`, destination: `${r.url}/:path*` });
  }
});
