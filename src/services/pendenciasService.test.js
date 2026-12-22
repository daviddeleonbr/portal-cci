import { beforeEach, describe, expect, it, vi } from 'vitest';

const { upload, remove, insert, resultado } = vi.hoisted(() => {
  const resultado = { atual: null };
  return {
    resultado,
    upload: vi.fn(async () => ({ error: null })),
    remove: vi.fn(async () => ({ error: null })),
    insert: vi.fn(() => ({ select: () => ({ single: async () => resultado.atual }) })),
  };
});
vi.mock('../lib/supabase', () => ({
  supabase: { from: () => ({ insert }), storage: { from: () => ({ upload, remove }) } },
}));
const { anexarArquivo } = await import('./pendenciasService');

describe('anexarArquivo', () => {
  const print = new File(['abc'], 'print.png', { type: 'image/png' });
  beforeEach(() => { vi.clearAllMocks(); resultado.atual = { data: { id: 'a1' }, error: null }; });

  it('grava o registro com o mesmo caminho do arquivo enviado, o tipo e o tamanho', async () => {
    await anexarArquivo('p1', print);
    const caminho = upload.mock.calls[0][0];
    expect(caminho).toMatch(/^p1\/[0-9a-f-]{36}\.png$/);
    expect(insert).toHaveBeenCalledWith({
      pendencia_id: 'p1', resposta_id: null, nome: 'print.png',
      storage_path: caminho, mime: 'image/png', tamanho: 3,
    });
  });

  it('se o registro falhar, apaga o arquivo enviado e repassa o erro', async () => {
    resultado.atual = { data: null, error: new Error('recusado') };
    await expect(anexarArquivo('p1', print)).rejects.toThrow('recusado');
    expect(remove).toHaveBeenCalledWith([upload.mock.calls[0][0]]);
  });
});
