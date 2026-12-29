// Grupos do menu lateral (item com `children`) — compartilhado pelo menu do
// admin (adminNavegacao.js) e do cliente (cliente/clienteNavegacao.js).

// Grupo com os filhos já filtrados por permissão: null se não sobrou nenhum, o
// próprio filho se sobrou um só (grupo de 1 item é só um clique a mais).
export function resolverGrupo(grupo, filhosVisiveis) {
  if (!filhosVisiveis.length) return null;
  if (filhosVisiveis.length === 1) return { icon: grupo.icon, ...filhosVisiveis[0] };
  return { ...grupo, children: filhosVisiveis };
}

// Itens clicáveis do menu, com os submenus (children) achatados.
export const itensDoMenu = (navigation) => navigation
  .flatMap(s => s.items.flatMap(it => (it.children ? it.children.map(c => ({ ...c, icon: c.icon || it.icon })) : [it])))
  .filter(it => it.href);

// Href "mais específico" que casa com a URL: evita que /bpo e
// /bpo/contas-pagar fiquem ativos ao mesmo tempo.
export function hrefAtivoDoMenu(navigation, pathname) {
  return itensDoMenu(navigation).reduce((melhor, { href }) => (
    (pathname === href || pathname.startsWith(href + '/')) && href.length > melhor.length ? href : melhor), '');
}
