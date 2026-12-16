// O "Resumo de ontem" está aberto? Os avisos de notificação (AvisosNotificacao)
// esperam ele fechar para não cobrir os botões do rodapé.
import { useSyncExternalStore } from 'react';

let aberto = false;
const ouvintes = new Set();

export function definirResumoAberto(v) {
  if (aberto === v) return;
  aberto = v;
  ouvintes.forEach(cb => cb());
}

const assinar = (cb) => { ouvintes.add(cb); return () => ouvintes.delete(cb); };
export const useResumoAberto = () => useSyncExternalStore(assinar, () => aberto, () => false);
