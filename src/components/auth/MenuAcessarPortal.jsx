// "Acessar portal" das páginas públicas: em vez de levar a uma tela só para
// escolher o portal, o próprio botão abre ali mesmo as duas opções.
//  - mouse: abre ao passar por cima (e fecha ao sair, com uma folga para não
//    piscar no caminho até a caixa); clicar mantém aberto
//  - toque / teclado: abre e fecha no clique (Enter/Espaço); Esc fecha
//  - celular: a caixa ocupa a largura da tela, logo abaixo do cabeçalho
// variante: 'texto' (cabeçalho no computador) | 'botao' (pílula no celular)
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
// `Motion` (maiúsculo): o lint não enxerga `motion.div` em JSX como uso da variável
import { AnimatePresence, motion as Motion } from 'framer-motion';
import { ArrowRight, Building2, ChevronDown, LogIn, ShieldCheck } from 'lucide-react';

const PORTAIS = [
  { href: '/cliente/login', Icone: Building2, nome: 'Portal do Cliente', texto: 'Relatórios, BPO e documentos do seu posto.' },
  { href: '/admin', Icone: ShieldCheck, nome: 'Portal Admin', texto: 'Acesso da equipe CCI.' },
];
const FOLGA_FECHAR_MS = 180;

export default function MenuAcessarPortal({ variante = 'texto' }) {
  const [aberto, setAberto] = useState(false);
  const raizRef = useRef(null);
  const botaoRef = useRef(null);
  const timer = useRef(null);

  const abrir = () => { clearTimeout(timer.current); setAberto(true); };
  const fecharDepois = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setAberto(false), FOLGA_FECHAR_MS); };

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!aberto) return undefined;
    const esc = (e) => { if (e.key === 'Escape') { setAberto(false); botaoRef.current?.focus(); } };
    const fora = (e) => { if (!raizRef.current?.contains(e.target)) setAberto(false); };
    document.addEventListener('keydown', esc);
    document.addEventListener('pointerdown', fora);
    return () => { document.removeEventListener('keydown', esc); document.removeEventListener('pointerdown', fora); };
  }, [aberto]);

  // Mouse: o hover já abriu — o clique só garante aberto. Toque/teclado: alterna.
  const clicar = (e) => {
    clearTimeout(timer.current);
    if (e.nativeEvent.pointerType === 'mouse') setAberto(true);
    else setAberto(v => !v);
  };

  return (
    <div ref={raizRef} className="lg:relative"
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') abrir(); }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') fecharDepois(); }}
      onBlur={(e) => { if (!raizRef.current?.contains(e.relatedTarget)) setAberto(false); }}>
      <button ref={botaoRef} type="button" onClick={clicar} aria-haspopup="menu" aria-expanded={aberto}
        className={variante === 'botao'
          ? 'inline-flex h-11 items-center gap-1.5 whitespace-nowrap rounded-full bg-blue-600 px-3.5 text-[13.5px] font-semibold text-white transition-colors active:bg-blue-700 min-[360px]:px-4'
          : `inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-2 text-[13px] transition-colors ${aberto ? 'bg-white/[0.06] text-white' : 'text-slate-300 hover:text-white'}`}>
        {variante === 'botao' && <LogIn className="hidden h-4 w-4 min-[360px]:block" aria-hidden="true" />}
        Acessar portal
        <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${aberto ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      <AnimatePresence>
        {aberto && (
          // pt-2 = ponte invisível entre o botão e a caixa (o mouse não "sai" no caminho)
          <Motion.div
            initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
            className="fixed inset-x-4 top-[calc(env(safe-area-inset-top)+3.75rem)] z-[60] pt-2 lg:absolute lg:inset-x-auto lg:right-0 lg:top-full lg:w-[21rem]">
            <div role="menu" aria-label="Escolha o portal"
              className="rounded-2xl border border-white/10 bg-[#0a1017]/95 p-2 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.8)] backdrop-blur-xl">
              <p className="px-3 pb-1.5 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-slate-500">Qual portal?</p>
              {PORTAIS.map((portal) => {
                const { href, nome, texto } = portal;
                const Icone = portal.Icone; // no corpo: o lint não vê o uso como componente na assinatura
                return (
                <Link key={href} to={href} role="menuitem" onClick={() => setAberto(false)}
                  className="group flex items-center gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-white/[0.06] focus-visible:bg-white/[0.06] focus-visible:outline-none">
                  <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl border border-blue-400/25 bg-blue-500/15 text-blue-200 transition-colors group-hover:bg-blue-500/25">
                    <Icone className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold text-white">{nome}</span>
                    <span className="block text-[12px] leading-snug text-slate-400">{texto}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 flex-shrink-0 text-slate-500 transition-all group-hover:translate-x-0.5 group-hover:text-blue-200" aria-hidden="true" />
                </Link>
                );
              })}
            </div>
          </Motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
