// Máscaras (DRE e Fluxo de Caixa) — "Detalhar até" um nível (tela e impressão).
// Nível k (1 = só os grupos de topo) mostra as linhas até a profundidade k-1:
// abre os grupos com profundidade < k-1. 'contas' abre todos os grupos, e aí as
// contas mapeadas aparecem embaixo de cada um. Subtotal/resultado não abrem.

const ehCalc = (g) => g.tipo === 'subtotal' || g.tipo === 'resultado';

export function profundidades(grupos = []) {
  const porId = new Map(grupos.map(g => [g.id, g]));
  const memo = new Map();
  const prof = (g, guarda = 0) => {
    if (memo.has(g.id)) return memo.get(g.id);
    const pai = g.parent_id ? porId.get(g.parent_id) : null;
    const d = pai && guarda < 50 ? prof(pai, guarda + 1) + 1 : 0;
    memo.set(g.id, d);
    return d;
  };
  grupos.forEach(g => prof(g));
  return memo;
}

// Níveis numéricos que fazem diferença: 1..(maior profundidade + 1).
export function niveisDisponiveis(grupos = []) {
  const prof = profundidades(grupos);
  const max = grupos.filter(g => !ehCalc(g)).reduce((m, g) => Math.max(m, prof.get(g.id) || 0), 0);
  return Array.from({ length: max + 1 }, (_, i) => i + 1);
}

export function gruposAbertosNoNivel(grupos = [], nivel) {
  const prof = profundidades(grupos);
  return new Set(grupos
    .filter(g => !ehCalc(g) && (nivel === 'contas' || (prof.get(g.id) || 0) < nivel - 1))
    .map(g => g.id));
}

// Nível que corresponde ao que está aberto agora (null = escolha manual).
export function nivelDoExpandido(grupos = [], expandidos = new Set()) {
  const abertos = new Set(grupos.filter(g => !ehCalc(g) && expandidos.has(g.id)).map(g => g.id));
  const igual = (s) => s.size === abertos.size && [...s].every(id => abertos.has(id));
  if (igual(gruposAbertosNoNivel(grupos, 'contas')) && abertos.size > 0) {
    // tudo aberto: é "contas" se o nível máximo numérico deixaria algo fechado
    const max = niveisDisponiveis(grupos).at(-1);
    if (!igual(gruposAbertosNoNivel(grupos, max))) return 'contas';
  }
  return niveisDisponiveis(grupos).find(n => igual(gruposAbertosNoNivel(grupos, n))) ?? null;
}
