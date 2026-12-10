// Acessibilidade: "Tamanho do texto" dos textos de leitura (mensagens, descrições).
// O sistema usa tamanhos fixos em px, então a fonte do navegador não muda nada —
// a preferência vira o atributo `data-tamanho-texto` no <html>, e a classe
// `.texto-leitura` (index.css) escala por ele. Fica salva no aparelho (localStorage)
// e vale para todas as telas que usam `.texto-leitura`, nos dois portais.
import { useSyncExternalStore } from 'react';

export const TAMANHOS_TEXTO = [
  { key: 'normal', rotulo: 'Texto normal' },
  { key: 'grande', rotulo: 'Texto grande' },
  { key: 'muito_grande', rotulo: 'Texto muito grande' },
];
const CHAVE = 'cci_tamanho_texto';
const EVENTO = 'cci:tamanho-texto';

function ler() {
  try {
    const v = localStorage.getItem(CHAVE);
    return TAMANHOS_TEXTO.some(t => t.key === v) ? v : 'normal';
  } catch { return 'normal'; }
}

function aplicar(valor) {
  if (typeof document === 'undefined') return;
  if (valor === 'normal') delete document.documentElement.dataset.tamanhoTexto;
  else document.documentElement.dataset.tamanhoTexto = valor;
}

// Chamado no main.jsx antes de renderizar (sem "piscar" no tamanho normal).
export function aplicarTamanhoTextoSalvo() { aplicar(ler()); }

export function definirTamanhoTexto(valor) {
  try { localStorage.setItem(CHAVE, valor); } catch { /* modo privado: vale só nesta aba */ }
  aplicar(valor);
  window.dispatchEvent(new Event(EVENTO));
}

function assinar(cb) {
  const onStorage = (e) => { if (e.key === CHAVE) { aplicar(ler()); cb(); } };
  window.addEventListener(EVENTO, cb);
  window.addEventListener('storage', onStorage); // outra aba mudou
  return () => { window.removeEventListener(EVENTO, cb); window.removeEventListener('storage', onStorage); };
}

export function useTamanhoTexto() {
  const valor = useSyncExternalStore(assinar, ler, () => 'normal');
  return [valor, definirTamanhoTexto];
}
