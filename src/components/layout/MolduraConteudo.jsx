// Moldura do conteúdo (desktop ≥lg): a área das páginas vira um painel de
// cantos arredondados, afastado da barra lateral e das bordas da tela, com a
// cor do menu/cabeçalho em volta — usada pelo AppLayout (admin) e pelo
// ClienteLayout. É uma camada FIXA, sem cliques, cuja sombra gigante
// (`.moldura-conteudo` no index.css) pinta tudo FORA do painel. Assim a página
// continua rolando a janela (barras `sticky` e ouvintes de `scroll` seguem
// iguais) e o conteúdo some por baixo dos cantos ao rolar.
// Fica abaixo do cabeçalho/menu (z-30/z-40) e dos modais; o layout reserva o
// respiro da direita (lg:mr-3) e de baixo (pb) para nada ficar escondido.
//
// Profundidade: escurecimento no topo quando já rolou e na base quando ainda
// há conteúdo abaixo (o conteúdo "entra" por baixo da moldura).
import { useEffect, useState } from 'react';
import { useModoMenu, classesModoMenu } from '../../lib/modoMenu';

const FOLGA = 4; // px — evita piscar no limite por arredondamento

function bordasRolagem() {
  const el = document.documentElement;
  const y = window.scrollY;
  return { topo: y > FOLGA, base: y + window.innerHeight < el.scrollHeight - FOLGA };
}

function useBordasRolagem() {
  const [bordas, setBordas] = useState({ topo: false, base: false });
  useEffect(() => {
    let quadro = 0;
    const medir = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => {
        const nova = bordasRolagem();
        setBordas(at => (at.topo === nova.topo && at.base === nova.base ? at : nova));
      });
    };
    medir();
    window.addEventListener('scroll', medir, { passive: true });
    window.addEventListener('resize', medir);
    // a página muda de altura ao carregar dados / trocar de rota
    const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(medir) : null;
    obs?.observe(document.body);
    return () => {
      cancelAnimationFrame(quadro);
      window.removeEventListener('scroll', medir);
      window.removeEventListener('resize', medir);
      obs?.disconnect();
    };
  }, []);
  return bordas;
}

const SOMBRA = 'absolute inset-x-0 h-10 transition-opacity duration-300';

export default function MolduraConteudo({ portal }) {
  const esquerda = classesModoMenu(useModoMenu(portal)).moldura;
  const { topo, base } = useBordasRolagem();
  return (
    <div aria-hidden="true"
      className={`moldura-conteudo pointer-events-none fixed top-16 right-3 bottom-3 z-20 hidden overflow-hidden rounded-2xl border lg:block print:hidden lg:transition-[left] lg:duration-300 ${esquerda}`}>
      <div className={`${SOMBRA} top-0 bg-gradient-to-b from-slate-900/10 to-transparent dark:from-black/45 ${topo ? 'opacity-100' : 'opacity-0'}`} />
      <div className={`${SOMBRA} bottom-0 bg-gradient-to-t from-slate-900/10 to-transparent dark:from-black/45 ${base ? 'opacity-100' : 'opacity-0'}`} />
    </div>
  );
}
