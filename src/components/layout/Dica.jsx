// Balão com o nome do ícone (mouse ou foco do teclado). Fica num portal, então
// não é cortado pela rolagem do menu. Usado no "Menu no topo".
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const ATRASO_MS = 150;

export default function Dica({ texto, ativo = true, children }) {
  const ref = useRef(null);
  const balao = useRef(null);
  const timer = useRef(null);
  const [pos, setPos] = useState(null);

  const mostrar = (atraso) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const r = ref.current?.getBoundingClientRect();
      if (r) setPos({ x: r.left + r.width / 2, y: r.bottom + 8 });
    }, atraso);
  };
  const esconder = () => { clearTimeout(timer.current); setPos(null); };
  useEffect(() => () => clearTimeout(timer.current), []);

  // Não deixa o balão passar da borda da janela
  useLayoutEffect(() => {
    if (!pos || !balao.current) return;
    const meia = balao.current.offsetWidth / 2 + 8;
    balao.current.style.left = `${Math.max(meia, Math.min(pos.x, document.documentElement.clientWidth - meia))}px`;
  }, [pos, texto]);

  return (
    <span ref={ref} className="inline-flex flex-shrink-0" onMouseEnter={() => mostrar(ATRASO_MS)} onMouseLeave={esconder}
      onFocus={(e) => { if (e.target.matches(':focus-visible')) mostrar(0); }} onBlur={esconder} onMouseDown={esconder}>
      {children}
      {ativo && pos && createPortal(
        <div ref={balao} role="tooltip"
          className="pointer-events-none fixed z-[70] w-max max-w-[280px] -translate-x-1/2 rounded-lg bg-gray-900 px-2.5 py-1.5 text-[12px] font-medium text-white shadow-lg"
          style={{ left: pos.x, top: pos.y }}>
          {texto}
        </div>,
        document.body,
      )}
    </span>
  );
}
