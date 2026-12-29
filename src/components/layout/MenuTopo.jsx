// "Menu no topo" (modo `topo` do Controle do menu, src/lib/modoMenu.js) — igual
// ao do Visor360. Só no desktop (≥lg); no celular o menu continua na gaveta.
//  - MenuTopo: os itens do menu viram ícones no cabeçalho, separados por seção.
//    O item da página atual mostra o nome; os outros, só o ícone (com balão).
//    Item com submenu abre a lista logo abaixo.
//  - ContaNoTopo: "Controle do menu" e o avatar (perfil / sair), que nos outros
//    modos ficam no rodapé da barra lateral.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { definirModoMenu } from '../../lib/modoMenu';
import { hrefAtivoDoMenu } from './menuGrupos';
import { ControleMenu, MenuUsuario } from './ControleMenuLateral';
import Dica from './Dica';

const LARGURA_CAIXA = 280; // máx. da lista (max-w abaixo), p/ não passar da borda

const clsItem = (ativo, aberto) => `relative flex h-9 flex-shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-[13px] font-medium xl:px-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
  ativo ? 'bg-blue-50 text-blue-700'
    : aberto ? 'bg-gray-100 text-gray-900'
      : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'}`;

export function MenuTopo({ navigation, badges = {}, atalho = null }) {
  const { pathname } = useLocation();
  const hrefAtivo = useMemo(() => hrefAtivoDoMenu(navigation, pathname), [navigation, pathname]);
  // A lista aberta guarda a rota: mudou de página, fecha sozinha
  const [lista, setLista] = useState(null);
  const aberta = lista?.rota === pathname ? lista : null;
  const faixaRef = useRef(null);

  // Janela estreita: a faixa rola de lado. Mantém o item atual à vista e deixa
  // a roda do mouse rolar (a barra de rolagem fica escondida).
  useEffect(() => {
    const el = faixaRef.current;
    const item = el?.querySelector('[data-ativo]');
    if (item) el.scrollLeft = item.offsetLeft - (el.clientWidth - item.offsetWidth) / 2;
  }, [hrefAtivo]);
  useEffect(() => {
    const el = faixaRef.current;
    if (!el) return undefined;
    const roda = (e) => {
      if (el.scrollWidth <= el.clientWidth || !e.deltaY) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
      setLista(null);
    };
    el.addEventListener('wheel', roda, { passive: false });
    return () => el.removeEventListener('wheel', roda);
  }, []);

  const alternar = (item, el) => {
    if (aberta?.item === item) { setLista(null); return; }
    const r = el.getBoundingClientRect();
    setLista({
      item, botao: el, rota: pathname, top: r.bottom + 8,
      left: Math.max(8, Math.min(r.left, document.documentElement.clientWidth - LARGURA_CAIXA - 8)),
    });
  };

  return (
    <nav aria-label="Menu" className="hidden min-w-0 flex-1 justify-center lg:flex">
      <div ref={faixaRef} className="menu-lateral relative flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-xl p-1">
        {atalho && (
          <Dica texto={atalho.name}>
            <a href={atalho.href} target="_blank" rel="noopener noreferrer" aria-label={atalho.name}
              className="flex h-9 items-center rounded-lg bg-blue-700 px-2 text-white transition-colors hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
              <atalho.icon className="h-[18px] w-[18px]" aria-hidden="true" />
            </a>
          </Dica>
        )}
        {navigation.map((secao, i) => (
          <div key={secao.section} role="group" aria-label={secao.section} className="flex flex-shrink-0 items-center gap-0.5">
            {(i > 0 || atalho) && <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-gray-200 xl:mx-1" />}
            {secao.items.map(item => (
              <ItemTopo key={item.name} item={item} hrefAtivo={hrefAtivo} aberto={aberta?.item === item}
                badge={item.badgeKey ? (badges[item.badgeKey] || 0) : 0} onAlternar={alternar} />
            ))}
          </div>
        ))}
      </div>
      {aberta && <ListaTopo lista={aberta} hrefAtivo={hrefAtivo} onFechar={() => setLista(null)} />}
    </nav>
  );
}

function ItemTopo({ item, hrefAtivo, aberto, badge, onAlternar }) {
  const Icone = item.icon;
  const ativo = item.children ? item.children.some(c => c.href === hrefAtivo) : item.href === hrefAtivo;
  const conteudo = (
    <>
      {Icone && <Icone className="h-[18px] w-[18px] flex-shrink-0" aria-hidden="true" />}
      {ativo && <span className="whitespace-nowrap">{item.name}</span>}
      {ativo && item.children && <ChevronDown className={`h-3.5 w-3.5 transition-transform ${aberto ? 'rotate-180' : ''}`} aria-hidden="true" />}
      {badge > 0 && (ativo
        ? <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[10px] font-bold tabular-nums text-white">{badge > 99 ? '99+' : badge}</span>
        : <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />)}
    </>
  );
  const comum = {
    'aria-label': badge > 0 ? `${item.name}: ${badge}` : item.name,
    'data-ativo': ativo ? '' : undefined,
  };
  return (
    <Dica texto={badge > 0 ? `${item.name} · ${badge}` : item.name} ativo={!aberto && !ativo}>
      {item.children ? (
        <button type="button" data-menu-topo="" aria-haspopup="menu" aria-expanded={aberto} {...comum}
          onClick={(e) => onAlternar(item, e.currentTarget)} className={clsItem(ativo, aberto)}>
          {conteudo}
        </button>
      ) : (
        <NavLink to={item.href} {...comum} className={() => clsItem(ativo, false)}>{conteudo}</NavLink>
      )}
    </Dica>
  );
}

function ListaTopo({ lista, hrefAtivo, onFechar }) {
  const { item, botao, left, top } = lista;
  const ref = useRef(null);
  useEffect(() => {
    // Clique em outro item com submenu não fecha aqui: ele troca a lista
    const fora = (e) => {
      if (!ref.current?.contains(e.target) && !e.target.closest?.('[data-menu-topo]')) onFechar();
    };
    const esc = (e) => { if (e.key === 'Escape') { onFechar(); botao.focus(); } };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', onFechar);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('resize', onFechar);
    };
  }, [botao, onFechar]);
  // A lista fica no fim da página (portal): leva o foco do teclado até ela
  useEffect(() => { ref.current?.querySelector('a')?.focus({ preventScroll: true }); }, [item]);

  return createPortal(
    <div ref={ref} role="menu" aria-label={item.name}
      className="fixed z-[70] min-w-[210px] max-w-[280px] rounded-xl border border-gray-200 bg-white p-1.5 shadow-2xl"
      style={{ left, top }}>
      <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500">{item.name}</p>
      {item.children.map(c => {
        const Icone = c.icon;
        const on = c.href === hrefAtivo;
        return (
          <NavLink key={c.href} to={c.href} role="menuitem" onClick={onFechar}
            className={() => `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              on ? 'bg-blue-50 font-medium text-blue-700' : 'text-gray-700 hover:bg-gray-50'}`}>
            {Icone && <Icone className={`h-4 w-4 flex-shrink-0 ${on ? 'text-blue-600' : 'text-gray-400'}`} aria-hidden="true" />}
            {c.name}
          </NavLink>
        );
      })}
    </div>,
    document.body,
  );
}

export function ContaNoTopo({ portal, nome, detalhe, onPerfil, onSair }) {
  const iniciais = nome.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
  return (
    <div className="hidden items-center gap-1 lg:flex">
      <ControleMenu topo modo="topo" onMudar={(m) => definirModoMenu(portal, m)} />
      <MenuUsuario topo nome={nome} detalhe={detalhe} onPerfil={onPerfil} onSair={onSair}
        className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-blue-600 text-xs font-semibold text-white hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">
        {iniciais}
      </MenuUsuario>
    </div>
  );
}
