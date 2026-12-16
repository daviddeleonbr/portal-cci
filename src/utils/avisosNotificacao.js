// Quais notificações acabaram de chegar (para o aviso na tela do computador).
// `conhecidas`: null na 1ª conferência, depois { ids: Set, desde: created_at mais recente
// da conferência anterior }. Só conta como nova a não lida, ainda não vista e que não é
// mais antiga que a folga — a lista tem limite, e apagar uma notificação traz de volta
// para ela uma antiga, que não pode virar aviso.
// `lista`: notificações da mais recente para a mais antiga. Devolve as novas na ordem de chegada.
const FOLGA_MS = 2 * 60_000; // gravações simultâneas podem aparecer fora de ordem

export function separarNovas(conhecidas, lista = []) {
  const ids = new Set(conhecidas?.ids);
  const corte = conhecidas?.desde ? Date.parse(conhecidas.desde) - FOLGA_MS : -Infinity;
  const novas = !conhecidas ? []
    : lista.filter(n => !n.lida_em && !ids.has(n.id) && Date.parse(n.created_at) >= corte).reverse();
  lista.forEach(n => ids.add(n.id));
  return { novas, conhecidas: { ids, desde: lista[0]?.created_at || conhecidas?.desde || null } };
}
