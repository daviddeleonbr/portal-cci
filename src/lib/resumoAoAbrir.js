// "Mostrar resumo ao abrir o app" — escolha do usuário (ligado por padrão),
// salva no aparelho e separada por usuário. Desligado, o resumo de ontem só abre
// pelo botão do cabeçalho. Diferente do "Não mostrar mais hoje", não expira.
import { useSyncExternalStore } from 'react';

const PREFIXO = 'cci_resumo_ao_abrir:';
const EVENTO = 'cci:resumo-ao-abrir';

export function lerResumoAoAbrir(usuarioId) {
  try { return localStorage.getItem(PREFIXO + usuarioId) !== 'nao'; }
  catch { return true; }
}

export function definirResumoAoAbrir(usuarioId, ligado) {
  try { localStorage.setItem(PREFIXO + usuarioId, ligado ? 'sim' : 'nao'); }
  catch { /* sem storage: não dá para lembrar */ }
  window.dispatchEvent(new Event(EVENTO));
}

function assinar(cb) {
  window.addEventListener(EVENTO, cb);
  window.addEventListener('storage', cb); // outras abas
  return () => { window.removeEventListener(EVENTO, cb); window.removeEventListener('storage', cb); };
}

export function useResumoAoAbrir(usuarioId) {
  return useSyncExternalStore(assinar, () => lerResumoAoAbrir(usuarioId), () => true);
}
