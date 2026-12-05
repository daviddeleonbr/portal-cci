// lazy() com recuperação de "chunk sumiu".
// ============================================================
// As páginas agora carregam sob demanda (code splitting em App.jsx). Depois
// de um deploy na Vercel, os arquivos JS antigos (hash no nome) deixam de
// existir: uma aba aberta antes do deploy que navega pra uma página ainda não
// visitada pede um chunk que não existe mais → "Failed to fetch dynamically
// imported module". Aqui, na 1ª falha, recarrega a página UMA vez (pega o
// index.html novo com os hashes novos). Se falhar de novo logo depois, deixa
// o erro subir (ErrorBoundary) em vez de entrar em loop de reload.
// ============================================================
import { lazy } from 'react';

const FLAG = 'cci:chunk-reload-em';
const JANELA_MS = 30_000; // não recarrega 2x em menos de 30s

export function lazyComRetry(importar) {
  return lazy(async () => {
    try {
      const mod = await importar();
      try { sessionStorage.removeItem(FLAG); } catch { /* noop */ }
      return mod;
    } catch (err) {
      let ultimo = 0;
      try { ultimo = Number(sessionStorage.getItem(FLAG)) || 0; } catch { /* noop */ }
      if (Date.now() - ultimo > JANELA_MS) {
        try { sessionStorage.setItem(FLAG, String(Date.now())); } catch { /* noop */ }
        window.location.reload();
        // Segura o render até o reload acontecer.
        return new Promise(() => {});
      }
      throw err;
    }
  });
}
