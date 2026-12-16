// Som das notificações (computador): duas notas curtas, tipo sininho, geradas pelo
// Web Audio (sem arquivo). Ligado por padrão; a escolha fica salva no aparelho.
// O navegador só libera áudio depois de um clique/tecla na página: antes disso, fica mudo.
import { useSyncExternalStore } from 'react';

const CHAVE = 'cci_som_notificacao';
const CHAVE_ULTIMO = 'cci_som_ultimo'; // última notificação tocada (várias abas = um som só)
const EVENTO = 'cci:som-notificacao';
const VOLUME = 0.11;
// Ré → Lá (quinta justa): [frequência Hz, início s]
const NOTAS = [[587.33, 0], [880, 0.13]];
// Sininho: fundamental + harmônicos fracos que somem antes: [múltiplo, volume, duração s]
const PARCIAIS = [[1, 1, 0.9], [2, 0.22, 0.45], [3, 0.07, 0.22]];

export function lerSomLigado() {
  try { return localStorage.getItem(CHAVE) !== 'nao'; } catch { return true; }
}

export function definirSomLigado(ligado) {
  try { localStorage.setItem(CHAVE, ligado ? 'sim' : 'nao'); } catch { /* sem storage: não dá para lembrar */ }
  window.dispatchEvent(new Event(EVENTO));
  if (ligado) tocar(); // amostra
}

function assinar(cb) {
  window.addEventListener(EVENTO, cb);
  window.addEventListener('storage', cb); // outras abas
  return () => { window.removeEventListener(EVENTO, cb); window.removeEventListener('storage', cb); };
}
export const useSomLigado = () => useSyncExternalStore(assinar, lerSomLigado, () => true);

// Agenda as notas num contexto de áudio
export function agendarNotas(ctx, inicio = ctx.currentTime + 0.02) {
  const saida = ctx.createGain();
  saida.gain.value = VOLUME;
  saida.connect(ctx.destination);
  NOTAS.forEach(([freq, quando]) => PARCIAIS.forEach(([mult, vol, dur]) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const t = inicio + quando;
    osc.frequency.value = freq * mult;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012); // ataque macio, sem estalo
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(saida);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }));
}

let ctx = null;
async function tocar() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    // sem interação ainda: o áudio ficaria represado e tocaria fora de hora
    if (!Ctx || navigator.userActivation?.hasBeenActive === false) return;
    ctx ||= new Ctx();
    if (ctx.state !== 'running') await ctx.resume();
    agendarNotas(ctx);
  } catch { /* áudio indisponível: o aviso na tela já basta */ }
}

// Toca uma vez por notificação, mesmo com o portal aberto em várias abas
export async function tocarSomNotificacao(id) {
  if (!lerSomLigado() || navigator.userActivation?.hasBeenActive === false) return;
  const primeira = () => {
    try {
      if (localStorage.getItem(CHAVE_ULTIMO) === String(id)) return false;
      localStorage.setItem(CHAVE_ULTIMO, String(id));
    } catch { /* sem storage: toca */ }
    return true;
  };
  const deve = navigator.locks ? await navigator.locks.request(CHAVE_ULTIMO, async () => primeira()) : primeira();
  if (deve) tocar();
}
