// Lista com marcadores em campo de texto simples ("• item"). Funções puras: recebem o
// texto e a posição do cursor e devolvem { texto, ini, fim } com a nova seleção.
export const MARCA = '• ';

// Liga/desliga os marcadores nas linhas da seleção (ou na linha do cursor).
export function alternarLista(texto, ini, fim = ini) {
  const de = texto.lastIndexOf('\n', ini - 1) + 1;
  const fimLinha = texto.indexOf('\n', fim);
  const ate = fimLinha === -1 ? texto.length : fimLinha;
  const linhas = texto.slice(de, ate).split('\n');
  const comTexto = linhas.filter(l => l.trim());
  const tirar = comTexto.length > 0 && comTexto.every(l => l.startsWith(MARCA));
  const novas = linhas.map(l => {
    if (tirar) return l.startsWith(MARCA) ? l.slice(MARCA.length) : l;
    if (l.startsWith(MARCA) || (!l.trim() && linhas.length > 1)) return l;
    // quem já separava com "-" ou "*" não fica com dois marcadores
    return MARCA + l.replace(/^\s*[-*•]\s*/, '');
  });
  const trecho = novas.join('\n');
  const pos = de + trecho.length;
  return { texto: texto.slice(0, de) + trecho + texto.slice(ate), ini: ini === fim ? pos : de, fim: pos };
}

// Depois de digitar: se acabou de pular linha dentro da lista, a linha nova já começa com
// marcador; pular linha num item vazio encerra a lista. Devolve null se não há o que fazer.
// (Compara os textos em vez da tecla: no teclado do Android o Enter nem sempre é informado.)
export function continuarLista(antes, depois, pos) {
  if (depois.length !== antes.length + 1 || depois[pos - 1] !== '\n') return null;
  const de = depois.lastIndexOf('\n', pos - 2) + 1;
  const linha = depois.slice(de, pos - 1);
  if (!linha.startsWith(MARCA.trimEnd())) return null;
  if (linha.trim() === MARCA.trim()) return { texto: depois.slice(0, de) + depois.slice(pos), ini: de, fim: de };
  const p = pos + MARCA.length;
  return { texto: depois.slice(0, pos) + MARCA + depois.slice(pos), ini: p, fim: p };
}
