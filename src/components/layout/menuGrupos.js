// Grupos do menu lateral (item com `children`) — compartilhado pelo menu do
// admin (adminNavegacao.js) e do cliente (cliente/clienteNavegacao.js).

// Grupo com os filhos já filtrados por permissão: null se não sobrou nenhum, o
// próprio filho se sobrou um só (grupo de 1 item é só um clique a mais).
export function resolverGrupo(grupo, filhosVisiveis) {
  if (!filhosVisiveis.length) return null;
  if (filhosVisiveis.length === 1) return { icon: grupo.icon, ...filhosVisiveis[0] };
  return { ...grupo, children: filhosVisiveis };
}
