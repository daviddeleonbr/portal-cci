// Abas padrão do projeto — modelo "pasta" (compacto, corporativo).
// PADRÃO: o conteúdo da aba ativa vai como `children` e fica DENTRO de um painel
// colado nas abas — a aba ativa tem a mesma cor do painel (+ faixa fina na cor da
// marca no topo), então aba e conteúdo viram uma peça só (a aba não "flutua").
// `classePainel`: respiro interno do painel (padrão p-3 sm:p-4; '' quando o
// próprio conteúdo já traz o cabeçalho/espaçamento, ex.: Contas a Pagar do BPO).
// Base da aba ativa com curvas côncavas (`.aba-pasta-ativa` no index.css): ela
// "escorre" para dentro do painel, como aba de navegador.
// Sem `children` (exceção): só a faixa de abas sobre uma linha de base.
// `alturaTotal` (padrão): o painel ocupa no mínimo a altura que sobra até o fim
// da área da página (o respiro de baixo do <main>); conteúdo maior cresce e a
// página rola. Desligue (false) quando há conteúdo DEPOIS do painel (ex.: o
// painel é só o cabeçalho da lista). Dentro de diálogos não se aplica.
// `alturaFixa` (desktop): o painel fica EXATAMENTE com essa altura e a página não
// rola — as abas ficam paradas e o conteúdo rola por dentro (o painel vira
// coluna flex: um filho com `lg:flex-1 lg:min-h-0 lg:overflow-auto` rola sozinho;
// senão rola o painel inteiro). Ex.: Cadastros.
// `margem`: espaço abaixo (padrão mb-4; '' quando o pai já espaça).
// `direita`: busca/filtros na MESMA linha das abas (no celular vão para cima).
// No celular a faixa rola na horizontal e traz a aba ativa para a vista.
// Teclado: setas ←/→, Home e End trocam de aba (padrão de tablist).
//
// abas: [{ id, rotulo, Icon?, contador?, alerta?, titulo?, desabilitada? }]
//   contador → número na pílula (some quando 0/vazio)
//   alerta   → pílula roxa (pede ação), mesmo com a aba inativa
//   titulo   → dica ao passar o mouse
import { useEffect, useId, useLayoutEffect, useRef } from 'react';

// Cor da aba ativa = cor do painel. Explícita (não `bg-white`): no escuro o
// index.css pinta `.bg-white` de #1e293b — a mesma dos cartões de dentro; aqui o
// painel fica um tom abaixo para os cartões internos se destacarem.
const FUNDO = 'bg-[#ffffff] dark:bg-[#172133]';
// Aba inativa: no claro, fundo cinza mais marcado + borda leve + texto mais forte
// (o cinza-100 sumia sobre o fundo da página). Cores explícitas: o index.css
// repinta bg-gray-* no escuro. No escuro: um tom ACIMA do painel (#172133) com
// borda e texto claros — antes quase sumia no fundo.
const INATIVA = 'border-gray-300/70 border-b-0 bg-[#e4e9ef] text-[#4b5563] hover:bg-[#d9e0e8] hover:text-[#111827] '
  + 'dark:border-slate-600/50 dark:bg-[#243045] dark:text-[#cbd5e1] dark:hover:bg-[#2d3b53] dark:hover:text-white';

export default function AbasPagina({
  abas, ativa, onTrocar, rotulo = 'Seções da página',
  direita = null, children = null, margem = 'mb-4', classePainel = 'p-3 sm:p-4', alturaTotal = true, alturaFixa = false,
}) {
  const ativaRef = useRef(null);
  const base = useId();
  const idAba = (id) => `${base}-aba-${id}`;
  useEffect(() => { ativaRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [ativa]);

  const habilitadas = abas.filter(a => !a.desabilitada);
  const teclar = (e) => {
    const i = habilitadas.findIndex(a => a.id === ativa);
    const n = { ArrowRight: (i + 1) % habilitadas.length, ArrowLeft: (i - 1 + habilitadas.length) % habilitadas.length, Home: 0, End: habilitadas.length - 1 }[e.key];
    if (n === undefined || !habilitadas[n]) return;
    e.preventDefault();
    onTrocar(habilitadas[n].id);
    document.getElementById(idAba(habilitadas[n].id))?.focus();
  };

  const comPainel = children != null;
  const painelRef = useRef(null);
  useAlturaRestante(painelRef, comPainel && (alturaTotal || alturaFixa), alturaFixa);

  // Ocupando a altura toda o painel vai até o fim da página: sem margem embaixo
  return (
    <div className={comPainel && (alturaTotal || alturaFixa) ? '' : margem}>
      <div className={`no-print flex flex-col-reverse gap-2 lg:flex-row lg:items-end lg:justify-between ${comPainel ? '' : 'border-b border-gray-200/80'}`}>
        <div role="tablist" aria-label={rotulo} onKeyDown={teclar}
          className="relative z-10 -mb-px flex min-w-0 items-end gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {abas.map(a => {
            const sel = a.id === ativa;
            const Icone = a.Icon;
            const n = Number(a.contador) || 0;
            return (
              <button key={a.id} id={idAba(a.id)} ref={sel ? ativaRef : null} type="button" role="tab"
                aria-selected={sel} aria-controls={comPainel ? `${base}-painel` : undefined}
                tabIndex={sel ? 0 : -1} disabled={a.desabilitada} title={a.titulo}
                onClick={() => onTrocar(a.id)}
                className={`relative inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-lg border px-3.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-500/50 disabled:cursor-not-allowed disabled:opacity-40 ${sel
                  // Faixa de destaque = sombra interna de 2px no topo (segue o arredondamento).
                  // Fundo explícito (não `bg-white`): no escuro o index.css pinta todo
                  // `button.bg-white` com a cor de campo e a aba destoaria do cartão (#1e293b).
                  ? `border-x border-b-0 border-t-0 border-gray-200/80 font-semibold text-gray-900 shadow-[inset_0_2px_0_0_var(--color-teal-600)] dark:border-slate-700/70 ${FUNDO} ${comPainel ? 'aba-pasta-ativa' : ''}`
                  : `font-medium ${INATIVA}`}`}>
                {Icone && <Icone className={`h-3.5 w-3.5 shrink-0 ${sel ? 'text-teal-600' : 'opacity-80'}`} strokeWidth={sel ? 2.25 : 2} aria-hidden="true" />}
                {a.rotulo}
                {n > 0 && (
                  <span className={`min-w-[1.25rem] rounded-full px-1.5 py-px text-center text-[10.5px] font-semibold leading-4 tabular-nums ${a.alerta
                    ? 'bg-violet-600 text-white'
                    : sel ? 'bg-teal-600 text-white' : 'bg-gray-200/90 text-gray-600'}`}>
                    {n > 999 ? '999+' : n}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {direita && (
          <div className="flex min-w-0 flex-wrap items-center gap-2 lg:flex-nowrap lg:pb-1.5">{direita}</div>
        )}
      </div>

      {comPainel && (
        // Canto superior esquerdo reto: a 1ª aba fica colada nele.
        <div ref={painelRef} role="tabpanel" id={`${base}-painel`} aria-labelledby={idAba(ativa)}
          className={`rounded-xl rounded-tl-none border border-gray-200/80 shadow-sm dark:border-slate-700/70 ${FUNDO} ${alturaFixa ? 'lg:flex lg:flex-col lg:overflow-y-auto' : ''} ${classePainel}`}>
          {children}
        </div>
      )}
    </div>
  );
}

// min-height do painel = da posição dele (na página, sem a rolagem) até o fim da
// área do <main> (descontado o padding de baixo, que já é o respiro da moldura).
// Mede direto no estilo (sem setState) e remede quando a janela ou a página
// mudam de tamanho (o que fica acima pode crescer ao carregar dados).
function useAlturaRestante(ref, ligado, fixa = false) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (!ligado || el.closest('[role="dialog"], [aria-modal="true"]')) {
      el.style.minHeight = ''; el.style.height = '';
      return undefined;
    }
    let quadro = 0;
    const medir = () => {
      const main = el.closest('main');
      const folga = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 16;
      const margemBaixo = parseFloat(getComputedStyle(el.parentElement).marginBottom) || 0; // `margem` do componente
      const topo = el.getBoundingClientRect().top + window.scrollY;
      const alvo = Math.max(0, Math.floor(window.innerHeight - topo - folga - margemBaixo));
      const atual = `${alvo}px`;
      // Altura fixa só no desktop (no celular a página rola normalmente)
      const fixo = fixa && window.innerWidth >= 1024;
      if (fixo) {
        if (el.style.height !== atual) el.style.height = atual;
        if (el.style.minHeight) el.style.minHeight = '';
      } else {
        if (el.style.minHeight !== atual) el.style.minHeight = atual;
        if (el.style.height) el.style.height = '';
      }
    };
    const agendar = () => { cancelAnimationFrame(quadro); quadro = requestAnimationFrame(medir); };
    medir();
    window.addEventListener('resize', agendar);
    const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(agendar) : null;
    obs?.observe(document.body);
    return () => {
      cancelAnimationFrame(quadro);
      window.removeEventListener('resize', agendar);
      obs?.disconnect();
      el.style.minHeight = ''; el.style.height = '';
    };
  }, [ref, ligado, fixa]);
}
