// Filtros sempre à mão: envolve a barra/cartão de filtros de uma tela. Quando ela
// some ao rolar (passa para cima do cabeçalho), aparece no canto superior direito
// um botão redondo de vidro líquido com o ícone de filtros. Clicar nele faz a
// PRÓPRIA barra flutuar num painel de vidro logo abaixo do botão — é o mesmo
// elemento (só muda o posicionamento), então nada é remontado: valores, buscas
// e seleções continuam como estão. O lugar dela na página fica reservado
// (sem pulo) e ela volta sozinha quando reaparece na tela.
// Fecha pelo X, pelo Esc ou pelo próprio botão. Sem rolagem/corte no painel: as
// listas suspensas dos filtros (absolutas) precisam vazar para fora dele.
//
// Uso: <FiltrosFlutuantes>{barra de filtros}</FiltrosFlutuantes>
//   rotulo → nome acessível ("Filtros" por padrão)
//   ativos → nº de filtros aplicados (bolinha no botão; opcional)
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SlidersHorizontal, X } from 'lucide-react';
import VidroLiquido from './VidroLiquido';

const TOPO = 64; // altura do cabeçalho (h-16): abaixo disso a barra está "visível"

export default function FiltrosFlutuantes({ children, rotulo = 'Filtros', ativos = 0, className = '' }) {
  const ref = useRef(null);
  const [fora, setFora] = useState(false);       // a barra saiu da tela (para cima)
  const [aberto, setAberto] = useState(false);   // flutuando
  const [reserva, setReserva] = useState(null);  // altura reservada na página enquanto flutua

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

      {fora && createPortal(
        <div className="no-print fixed right-4 top-[4.75rem] z-[45] lg:right-9">
          <VidroLiquido raio={22} className="vidro-entra">
            <button type="button" onClick={() => (aberto ? setAberto(false) : abrir())}
              aria-expanded={aberto} aria-label={aberto ? `Fechar ${rotulo.toLowerCase()}` : `Abrir ${rotulo.toLowerCase()}`}
              title={rotulo}
              className="relative flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-95">
              {aberto ? <X className="h-5 w-5" aria-hidden="true" /> : <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />}
              {ativos > 0 && !aberto && (
                <span className="absolute -right-0.5 -top-0.5 min-w-[1.125rem] rounded-full bg-teal-600 px-1 text-center text-[10px] font-bold leading-[1.125rem] text-white">
                  {ativos}
                </span>
              )}
            </button>
          </VidroLiquido>
        </div>,
        document.body,
      )}
    </>
  );
}
