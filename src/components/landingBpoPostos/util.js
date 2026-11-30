// Hooks e formatadores da landing BPO Postos (separados dos componentes por
// causa do fast refresh).

import { useEffect, useState, useSyncExternalStore } from 'react';
import { animate } from 'framer-motion';

// ─── Formatação ──────────────────────────────────────────────────────────
export const brl = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const litros = (n) => `${Math.round(n).toLocaleString('pt-BR')} L`;

// ─── Hooks ───────────────────────────────────────────────────────────────
// Media query reativa (SSR não existe aqui — SPA).
export function useMedia(query) {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

// Número que "corre" de 0 até o alvo quando `ativo` vira true.
export function useContagem(alvo, ativo, { duracao = 1.1, parado = false } = {}) {
  const [valor, setValor] = useState(parado ? alvo : 0);
  useEffect(() => {
    if (parado) return undefined;
    if (!ativo) return undefined;
    const ctrl = animate(0, alvo, { duration: duracao, ease: [0.22, 1, 0.36, 1], onUpdate: setValor });
    return () => ctrl.stop();
  }, [alvo, ativo, duracao, parado]);
  return parado ? alvo : valor;
}
