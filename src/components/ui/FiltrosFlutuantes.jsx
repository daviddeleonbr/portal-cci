// Filtros sempre à mão: envolve a barra/cartão de filtros de uma tela. Quando ela
// some ao rolar (passa para cima do cabeçalho), ela "vira" o botão: uma pílula de
// vidro com o ícone na cor da marca + "Filtros" nasce com a largura e a posição
// da barra e encolhe até o canto superior direito (e faz o caminho de volta
// quando a barra reaparece). Clicar nele faz a
// PRÓPRIA barra flutuar num painel de vidro logo abaixo do botão — é o mesmo
// elemento (só muda o posicionamento), então nada é remontado: valores, buscas
// e seleções continuam como estão. O lugar dela na página fica reservado
// (sem pulo) e ela volta sozinha quando reaparece na tela.
// Fecha pelo X, pelo Esc ou pelo próprio botão. Sem rolagem/corte no painel: as
// listas suspensas dos filtros (absolutas) precisam vazar para fora dele.
//
// Uso: <FiltrosFlutuantes>{barra de filtros}</FiltrosFlutuantes>
//   rotulo → nome acessível ("Filtros" por padrão)
//   ativos → aceito por compatibilidade; o botão não mostra mais contador
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SlidersHorizontal, X } from 'lucide-react';
// `Motion` (maiúsculo): o lint não enxerga `motion.div` em JSX como uso da variável
import { AnimatePresence, motion as Motion, useReducedMotion } from 'framer-motion';
import VidroLiquido from './VidroLiquido';

const TOPO = 64; // altura do cabeçalho (h-16): abaixo disso a barra está "visível"
const MOLA = { type: 'spring', stiffness: 360, damping: 34, mass: 0.9 };

export default function FiltrosFlutuantes({ children, rotulo = 'Filtros', className = '' }) {
  const ref = useRef(null);
  const [fora, setFora] = useState(false);       // a barra saiu da tela (para cima)
  const [aberto, setAberto] = useState(false);   // flutuando
  const [reserva, setReserva] = useState(null);  // altura reservada na página enquanto flutua
  // De onde o botão "nasce": largura e recuo à direita da barra na tela
  const [origem, setOrigem] = useState(null);
  const semMovimento = useReducedMotion();

  // Saiu da tela? Observa a posição (a barra pode mudar de altura).
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let quadro = 0;
    const medir = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => {
        // Flutuando, quem diz onde a barra "estaria" é o espaço reservado
        const alvo = aberto ? el.previousElementSibling : el;
        const r = alvo?.getBoundingClientRect();
        if (!r) return;
        const saiu = r.bottom < TOPO + 8;
        const w = Math.round(r.width); const d = Math.round(window.innerWidth - r.right);
        setOrigem(o => (o && o.w === w && o.d === d ? o : { w, d }));
        setFora(saiu);
        if (!saiu) setAberto(false); // voltou à vista: ela desce para o lugar dela
      });
    };
    medir();
    window.addEventListener('scroll', medir, { passive: true });
    window.addEventListener('resize', medir);
    return () => { cancelAnimationFrame(quadro); window.removeEventListener('scroll', medir); window.removeEventListener('resize', medir); };
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [aberto]);

  const abrir = () => {
    setReserva(ref.current?.offsetHeight || 0);
    setAberto(true);
  };

  return (
    <>
      {/* Espaço reservado (só enquanto flutua) */}
      <div aria-hidden="true" style={aberto && reserva != null ? { height: reserva } : { display: 'none' }} />

      <div ref={ref} role={aberto ? 'dialog' : undefined} aria-label={aberto ? rotulo : undefined}
        className={aberto
          ? 'no-print fixed right-4 top-[7.5rem] z-[45] isolate w-[min(64rem,calc(100vw-2rem))] rounded-2xl p-2 pt-9 vidro-entra lg:right-9'
          : className}>
        {children}
        {/* Depois dos filhos: entrar/sair do modo flutuante não remonta a barra */}
        {aberto && (
          <>
            <VidroLiquido raio={16} aria-hidden="true" className="-z-10" style={{ position: 'absolute', inset: 0 }} />
            <div className="absolute inset-x-3 top-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider vidro-texto-2">
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" /> {rotulo}
              </span>
              <button type="button" onClick={() => setAberto(false)} aria-label="Fechar filtros"
                className="vidro-fechar flex h-7 w-7 items-center justify-center rounded-full">
                <X className="h-4 w-4" />
              </button>
            </div>
          </>
        )}
      </div>

      {createPortal(
        <AnimatePresence>
          {fora && (() => {
            // Canto superior direito (mesmo recuo do painel: right-4 / lg:right-9)
            const direita = typeof window !== 'undefined' && window.innerWidth >= 1024 ? 36 : 16;
            // A barra "vira" o botão: começa com a largura/posição dela e encolhe até a pílula
            const daBarra = semMovimento || !origem
              ? { opacity: 0 }
              : { opacity: 0, y: -14, width: origem.w, right: origem.d, borderRadius: 16 };
            return (
              <Motion.div key="botao-filtros"
                className="vidro-liquido no-print top-[4.75rem] z-[45]"
                // position no style: a classe .vidro-liquido põe `relative` e ganharia do `fixed` do Tailwind
                style={{ position: 'fixed', right: direita, borderRadius: 22 }}
                initial={daBarra}
                animate={{ opacity: 1, y: 0, width: 'auto', right: direita, borderRadius: 22 }}
                exit={daBarra}
                transition={{ ...MOLA, opacity: { duration: 0.22 } }}>
                <button type="button" onClick={() => (aberto ? setAberto(false) : abrir())}
                  aria-expanded={aberto} aria-label={aberto ? `Fechar ${rotulo.toLowerCase()}` : `Abrir ${rotulo.toLowerCase()}`}
                  className="group/filtros flex h-11 items-center gap-2 whitespace-nowrap rounded-full pl-1.5 pr-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-500/60">
                  <span className="vidro-acao flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-transform group-hover/filtros:scale-105">
                    {aberto ? <X className="h-4 w-4" aria-hidden="true" /> : <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />}
                  </span>
                  <span className="text-[13px] font-semibold">{aberto ? 'Fechar' : rotulo}</span>
                </button>
              </Motion.div>
            );
          })()}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
