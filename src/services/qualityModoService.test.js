import { beforeEach, describe, expect, it, vi } from 'vitest';

const redes = [
  { id: 'r1', chave: 'antiga', modo_quality: 'repassador1' },
  { id: 'r2', chave: 'outra', modo_quality: 'direto' },
];
vi.mock('../lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ is: async () => ({ data: redes, error: null }) }) }) },
}));
vi.mock('./qualityUsoService', () => ({ fetchComRegistro: vi.fn() }));

describe('caminho da chave ainda não salva', () => {
  let s;
  beforeEach(async () => { vi.resetModules(); s = await import('./qualityModoService'); });

  it('chave nova usa o caminho da rede que vai recebê-la', async () => {
    s.usarCaminhoDaRede('nova', 'r1');
    expect(await s.destinoDaChave('nova')).toEqual({ id: 'repassador1', rota: '/api/repassador1', redeId: 'r1' });
  });

  it('chave já salva segue o modo da própria rede', async () => {
    s.usarCaminhoDaRede('outra', 'r1');
    expect(await s.destinoDaChave('outra')).toMatchObject({ id: 'direto', redeId: 'r2' });
  });

  it('rede nova, ainda sem cadastro, continua no direto', async () => {
    s.usarCaminhoDaRede('nova', undefined);
    expect(await s.destinoDaChave('nova')).toEqual({ id: 'direto', rota: '/api/quality', redeId: null });
  });
});
