// HERO — "O dinheiro que não fecha".
//
// Composição: três janelas (fechamento de caixa, extrato bancário, LMC) começam
// soltas e tortas, com fragmentos de movimentação boiando; alinham, os valores
// que se correspondem são ligados por fios, a divergência acende em amarelo e a
// cena termina organizada (caixa conferido / extrato conciliado / LMC organizado).
//
// Roda 1x quando o palco entra na tela (no celular ele fica abaixo da dobra)
// e PARA no estado final (loop infinito competiria com
// a leitura do título). "Rever" repete. Com prefers-reduced-motion já nasce no
// estado final.
//
// CELULAR: composição própria — o 2º botão e a frase de apoio saem de cima do
// palco (a 1ª janela já aparece na 1ª tela e puxa a rolagem), as janelas ficam
// mais enxutas (o LMC mostra só saídas e fechamento) pra cena inteira caber em
// uma tela, e não há fios (geometria apertada): a ligação é feita pelas marcas
// coloridas de par em cada linha.

import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useInView, useReducedMotion } from 'framer-motion';
import { MENSAGENS } from './config';
import { brl, litros, useMedia } from './util';
import { BotaoWhats, Container, IconeAlerta, IconeCheck, Ilustrativo, LinkAncora, PainelUI, Selo } from './primitivos';

const SUAVE = [0.22, 1, 0.36, 1];

// Valores demonstrativos (a diferença do PIX é o "gancho" da cena).
const CAIXA = [
  { id: 'din', rotulo: 'Dinheiro', texto: brl(4180) },
  { id: 'car', rotulo: 'Cartões', texto: brl(12149.3) },
  { id: 'pix', rotulo: 'PIX', texto: brl(3420), diverge: true },
  { id: 'lit', rotulo: 'Gasolina vendida', texto: litros(4812) },
];
const EXTRATO = [
  { id: 'din', rotulo: 'Depósito em espécie', texto: brl(4180) },
  { id: 'car', rotulo: 'Crédito de cartões', texto: brl(12149.3) },
  { id: 'pix', rotulo: 'PIX recebidos', texto: brl(3381.5), diverge: true },
];
const LMC = [
  { rotulo: 'Estoque de abertura', texto: litros(12400), soDesktop: true },
  { rotulo: 'Entradas (notas fiscais)', texto: litros(10000), soDesktop: true },
  { id: 'lit', rotulo: 'Saídas pelos bicos', texto: litros(4812) },
  { rotulo: 'Estoque de fechamento', texto: litros(17588) },
];
// Cor da marca de par (liga visualmente a mesma movimentação nas duas janelas).
const COR_PAR = { din: '#0E766D', car: '#1F2B3A', pix: '#FCB61A', lit: '#0E7A6B' };
const FIOS = [
  { id: 'din', de: 'cx-din', para: 'ex-din' },
  { id: 'car', de: 'cx-car', para: 'ex-car' },
  { id: 'pix', de: 'cx-pix', para: 'ex-pix', diverge: true },
  { id: 'lit', de: 'cx-lit', para: 'lmc-lit' },
];
const ETAPAS = ['Recebido', 'Conectando', 'Conferindo', 'Organizado'];
// Fragmentos soltos do início (somem quando a conferência começa).
const FRAGMENTOS = [
  { t: 'PIX 14:32', x: '44%', y: '2%', r: -8 },
  { t: 'R$ 38,50 ?', x: '4%', y: '58%', r: 6, alerta: true },
  { t: 'Sangria T2', x: '70%', y: '47%', r: 5 },
  { t: 'Cupom 1182', x: '36%', y: '88%', r: -4, soDesktop: true },
  { t: 'Tanque 02', x: '82%', y: '4%', r: 9, soDesktop: true },
];
// Deslocamento de cada janela no estado "desorganizado".
const SOLTO = {
  desktop: { caixa: { x: -26, y: 34, rotate: -7 }, extrato: { x: 34, y: -22, rotate: 6 }, lmc: { x: -56, y: 26, rotate: -4 } },
  mobile: { caixa: { x: -8, y: 6, rotate: -2.5 }, extrato: { x: 10, y: -2, rotate: 2.5 }, lmc: { x: -6, y: 4, rotate: -2 } },
};

function Linha({ ancora, item, fase, escuro = false }) {
  const pareada = !!item.id && fase >= 2;
  const diverge = pareada && item.diverge;
  const ok = !!item.id && fase >= 3 && !item.diverge;
  return (
    <div
      data-ancora={ancora}
      className={`flex items-center justify-between gap-3 rounded-lg px-2.5 py-[7px] transition-colors duration-500 ${diverge ? 'bg-[#FCB61A]/20' : ''}`}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span
          className="h-2 w-2 shrink-0 rounded-full transition-[background-color,transform] duration-500"
          style={{ backgroundColor: pareada ? COR_PAR[item.id] : (escuro ? 'rgba(247,247,247,0.15)' : 'rgba(13,17,23,0.12)'), transform: pareada ? 'scale(1)' : 'scale(0.7)' }}
          aria-hidden="true"
        />
        <span className={`truncate text-[12.5px] ${escuro ? 'text-[#F7F7F7]/75' : 'text-[#22262B]/80'}`}>{item.rotulo}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <span className={`font-mono text-[12.5px] font-medium tabular-nums ${diverge ? 'text-[#0D1117]' : ''}`}>{item.texto}</span>
        <span className="grid h-4 w-4 place-items-center">
          {ok && (
            <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 22 }} className="grid h-4 w-4 place-items-center rounded-full bg-[#0E766D] text-[#F7F7F7]">
              <IconeCheck className="h-2.5 w-2.5" />
            </motion.span>
          )}
          {diverge && fase >= 3 && (
            <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="grid h-4 w-4 place-items-center text-[#0D1117]">
              <IconeAlerta className="h-3.5 w-3.5" />
            </motion.span>
          )}
        </span>
      </span>
    </div>
  );
}

// As três janelas + fios. Exportado porque o CTA final retoma a cena já resolvida.
export function PalcoConferencia({ fase, mobile, escuro = false, corFio = '#0E766D' }) {
  const palcoRef = useRef(null);
  const [fios, setFios] = useState([]);
  const desenhaFios = fase >= 2 && !mobile;

  // Mede as linhas pareadas e desenha as curvas entre elas. O ResizeObserver
  // dispara já ao observar (1ª medição) e a cada mudança de tamanho do palco.
  useEffect(() => {
    const palco = palcoRef.current;
    if (!palco || !desenhaFios) return undefined;
    const medir = () => {
      const base = palco.getBoundingClientRect();
      const caixa = (sel) => palco.querySelector(`[data-ancora="${sel}"]`)?.getBoundingClientRect();
      setFios(FIOS.map((f) => {
        const a = caixa(f.de); const b = caixa(f.para);
        if (!a || !b) return null;
        const x1 = a.right - base.left + 6; const y1 = a.top + a.height / 2 - base.top;
        const x2 = b.left - base.left - 6; const y2 = b.top + b.height / 2 - base.top;
        const dx = (x2 - x1) * 0.5;
        return { ...f, d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
      }).filter(Boolean));
    };
    const ro = new ResizeObserver(medir);
    ro.observe(palco);
    return () => ro.disconnect();
  }, [desenhaFios]);

  const solto = SOLTO[mobile ? 'mobile' : 'desktop'];
  const pose = (qual) => (fase === 0 ? solto[qual] : { x: 0, y: 0, rotate: 0 });
  const trans = { duration: 1, ease: SUAVE };
  const selo = (txt) => (fase >= 3 ? <Selo tipo="ok" escuro={escuro}>{txt}</Selo> : <Selo escuro={escuro}>{fase >= 2 ? 'Conferindo…' : 'Aguardando'}</Selo>);

  return (
    <div ref={palcoRef} className="relative grid grid-cols-1 gap-3 lg:grid-cols-[1.05fr_1fr] lg:gap-x-12 lg:gap-y-5">
      {/* Fragmentos soltos */}
      <AnimatePresence>
        {fase <= 1 && FRAGMENTOS.filter(f => !(mobile && f.soDesktop)).map((f, i) => (
          <motion.span
            key={f.t}
            initial={{ opacity: 0, scale: 0.8, rotate: f.r }}
            animate={{ opacity: 1, scale: 1, rotate: fase === 0 ? f.r : 0, y: fase === 0 ? [0, -6, 0] : 0 }}
            exit={{ opacity: 0, scale: 0.6, transition: { duration: 0.35 } }}
            transition={{ duration: 0.6, delay: i * 0.08, y: { duration: 3 + i * 0.4, repeat: Infinity, ease: 'easeInOut' } }}
            style={{ left: f.x, top: f.y }}
            className={`pointer-events-none absolute z-20 rounded-md px-2 py-1 font-mono text-[10.5px] font-medium shadow-[0_8px_18px_-10px_rgba(13,17,23,0.5)] ${f.alerta ? 'bg-[#FCB61A] text-[#0D1117]' : 'border border-[#0D1117]/10 bg-[#FFFFFF] text-[#22262B]'}`}
            aria-hidden="true"
          >
            {f.t}
          </motion.span>
        ))}
      </AnimatePresence>

      {/* Fios de conferência (desktop) */}
      {desenhaFios && (
        <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible" aria-hidden="true">
          {fios.map((f, i) => (
            <motion.path
              key={f.id}
              d={f.d}
              fill="none"
              stroke={f.diverge ? '#FCB61A' : corFio}
              strokeWidth={f.diverge ? 2 : 1.5}
              strokeDasharray={f.diverge ? '5 5' : undefined}
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 0.7, delay: i * 0.28, ease: SUAVE }}
            />
          ))}
        </svg>
      )}
      {desenhaFios && fios.filter(f => f.diverge).map(f => (
        <motion.span
          key={f.id}
          initial={{ opacity: 0, scale: 0.7 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 1.1, type: 'spring', stiffness: 380, damping: 20 }}
          style={{ left: f.mx, top: f.my }}
          className="absolute z-20 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-[#FCB61A] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[#0D1117] shadow-[0_8px_20px_-8px_rgba(252,182,26,0.9)]"
        >
          ≠ {brl(38.5)}
        </motion.span>
      ))}

      {/* Fechamento de caixa */}
      <motion.div initial={false} animate={pose('caixa')} transition={trans} className="mr-5 self-center lg:row-span-2 lg:mr-0">
        <PainelUI titulo="Fechamento de caixa" sub="DIA 14" status={selo('Caixa conferido')} escuro={escuro}>
          <div className="space-y-0.5 p-2">
            {CAIXA.map(l => <Linha key={l.id} ancora={`cx-${l.id}`} item={l} fase={fase} escuro={escuro} />)}
          </div>
          <div className={`flex items-center justify-between border-t px-4 py-2.5 text-[11.5px] ${escuro ? 'border-[#F7F7F7]/[0.08] text-[#F7F7F7]/55' : 'border-[#0D1117]/[0.07] text-[#22262B]/60'}`}>
            <span>Divergências</span>
            <span className={`font-mono font-semibold ${fase >= 2 ? 'text-[#b37d00]' : ''}`}>{fase >= 3 ? '1 apontada' : fase >= 2 ? '1 encontrada' : '—'}</span>
          </div>
        </PainelUI>
      </motion.div>

      {/* Extrato bancário */}
      <motion.div initial={false} animate={pose('extrato')} transition={{ ...trans, delay: 0.08 }} className="ml-5 lg:ml-0">
        <PainelUI titulo="Extrato bancário" sub="CONTA MOVIMENTO" status={selo('Extrato conciliado')} escuro={escuro}>
          <div className="space-y-0.5 p-2">
            {EXTRATO.map(l => <Linha key={l.id} ancora={`ex-${l.id}`} item={l} fase={fase} escuro={escuro} />)}
          </div>
        </PainelUI>
      </motion.div>

      {/* LMC */}
      <motion.div initial={false} animate={pose('lmc')} transition={{ ...trans, delay: 0.16 }} className="mr-2 lg:mr-0">
        <PainelUI titulo="LMC" sub="GASOLINA COMUM" status={selo('LMC organizado')} escuro={escuro}>
          <div className="space-y-0.5 p-2">
            {LMC.filter(l => !(mobile && l.soDesktop)).map(l => <Linha key={l.rotulo} ancora={l.id ? `lmc-${l.id}` : undefined} item={l} fase={fase} escuro={escuro} />)}
          </div>
        </PainelUI>
      </motion.div>
    </div>
  );
}

export default function Hero() {
  const reduzido = !!useReducedMotion();
  const mobile = !useMedia('(min-width: 1024px)');
  const [fase, setFase] = useState(() => (reduzido ? 3 : 0));
  const [rodada, setRodada] = useState(0);
  const palcoRef = useRef(null);
  // No celular espera metade do palco aparecer (ele começa na beira da 1ª tela).
  const visivel = useInView(palcoRef, { amount: mobile ? 0.5 : 0.3, once: true });

  useEffect(() => {
    if (reduzido || !visivel) return undefined;
    const ts = [
      setTimeout(() => setFase(1), 1300),
      setTimeout(() => setFase(2), 2700),
      setTimeout(() => setFase(3), 5000),
    ];
    return () => ts.forEach(clearTimeout);
  }, [rodada, reduzido, visivel]);

  const rever = () => { setFase(0); setRodada(r => r + 1); };

  return (
    <section id="topo" className="relative overflow-hidden bg-[#F7F7F7] pt-[5.25rem] pb-14 sm:pt-28 sm:pb-16 lg:pb-24 lg:pt-36">
      {/* Malha fina + triângulos da marca como marca-d'água */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.5]"
        style={{ backgroundImage: 'linear-gradient(rgba(13,17,23,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(13,17,23,0.045) 1px, transparent 1px)', backgroundSize: '56px 56px', maskImage: 'linear-gradient(180deg, #000 30%, transparent 95%)', WebkitMaskImage: 'linear-gradient(180deg, #000 30%, transparent 95%)' }}
        aria-hidden="true"
      />
      <svg viewBox="0 0 531 533" className="pointer-events-none absolute -right-24 -top-10 h-[560px] w-[560px] opacity-[0.05] lg:-right-10" aria-hidden="true">
        <polygon points="0,37 218,37 218,250" fill="#FCB61A" />
        <polygon points="222,0 531,0 531,308" fill="#0E766D" />
        <polygon points="194,273 458,273 458,532" fill="#0E766D" />
      </svg>

      <Container className="relative grid items-center gap-9 sm:gap-12 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] lg:gap-10">
        <div>
          <motion.p
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: SUAVE }}
            className="inline-flex items-center gap-2 rounded-full border border-[#0E766D]/25 bg-[#0E766D]/[0.06] px-3 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#0E766D]"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#0E766D]" aria-hidden="true" />
            BPO para postos de combustíveis
          </motion.p>

          <motion.h1
            initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.08, ease: SUAVE }}
            className="font-display mt-5 text-[2.2rem] font-bold leading-[1.04] tracking-[-0.035em] text-[#0D1117] sm:text-[3rem] lg:text-[2.7rem] xl:text-[3.2rem]"
          >
            Seu posto vende todos os dias. Mas será que todos os caixas{' '}
            <span className="relative inline-block whitespace-nowrap text-[#0E766D]">
              realmente fecham?
              <svg viewBox="0 0 300 14" preserveAspectRatio="none" className="absolute -bottom-1.5 left-0 h-3 w-full" aria-hidden="true">
                <motion.path
                  d="M3 9 C 60 2, 120 12, 180 6 S 270 4, 297 8"
                  fill="none" stroke="#FCB61A" strokeWidth="4" strokeLinecap="round"
                  initial={{ pathLength: reduzido ? 1 : 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, delay: 0.9, ease: SUAVE }}
                />
              </svg>
            </span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.2, ease: SUAVE }}
            className="mt-5 max-w-[34rem] text-[1.02rem] leading-relaxed text-[#22262B]/80 sm:mt-6 sm:text-lg"
          >
            A CCI assume o fechamento de caixas, a conciliação de extratos e o LMC do seu posto. Uma equipe especializada cuidando dessas rotinas para você.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.3, ease: SUAVE }}
            className="mt-7 flex flex-col gap-3 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center"
          >
            <BotaoWhats mensagem={MENSAGENS.hero} origem="hero" tamanho="lg" className="w-full sm:w-auto">Quero terceirizar essas rotinas</BotaoWhats>
            {/* No celular o próprio palco, logo abaixo, faz o papel de "continue" */}
            <div className="hidden sm:block">
              <LinkAncora href="#video" tamanho="lg">Ver o vídeo de 2 min <span aria-hidden="true">↓</span></LinkAncora>
            </div>
          </motion.div>

          <motion.p
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.5 }}
            className="mt-7 hidden max-w-[30rem] border-l-2 border-[#FCB61A] pl-4 text-sm leading-snug text-[#22262B]/70 lg:block"
          >
            Especializado exclusivamente na operação financeira de postos de combustíveis.
          </motion.p>
        </div>

        {/* Palco da conferência */}
        <div ref={palcoRef} className="relative">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <ol className="flex items-center gap-1.5" aria-label="Etapas da conferência demonstrada">
              {ETAPAS.map((e, i) => (
                <li key={e} className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.1em] transition-colors duration-500 ${i === fase ? 'bg-[#0D1117] text-[#F7F7F7]' : i < fase ? 'text-[#0E766D]' : 'text-[#22262B]/35'}`}>
                  <span className={i === fase ? '' : 'hidden sm:inline'}>{e}</span>
                  <span className={i === fase ? 'hidden' : 'sm:hidden'} aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                </li>
              ))}
            </ol>
            <Ilustrativo />
          </div>

          <PalcoConferencia fase={fase} mobile={mobile} />

          <div className="mt-4 flex min-h-[28px] items-center justify-between gap-3">
            <p className="text-[12.5px] leading-snug text-[#22262B]/65" aria-live="polite">
              {fase === 0 && 'Movimentações do dia, cada uma em um lugar.'}
              {fase === 1 && 'Caixa, extrato e LMC lado a lado.'}
              {fase === 2 && 'Cada valor é comparado com o seu correspondente.'}
              {fase === 3 && 'Rotina conferida — e a divergência do PIX apontada para análise.'}
            </p>
            {fase === 3 && !reduzido && (
              <button type="button" onClick={rever} className="shrink-0 rounded-full px-2.5 py-1 font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#0E766D] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E766D]">
                ↻ Rever
              </button>
            )}
          </div>

          {/* Celular: apoio + "continue" depois da cena (no desktop ficam ao lado do título) */}
          <div className="mt-7 lg:hidden">
            <p className="border-l-2 border-[#FCB61A] pl-4 text-sm leading-snug text-[#22262B]/70">
              Especializado exclusivamente na operação financeira de postos de combustíveis.
            </p>
            <a href="#video" className="mt-5 inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-[#0E766D] underline decoration-[#0E766D]/30 underline-offset-4 sm:hidden">
              Ver o vídeo de 2 min <span aria-hidden="true">↓</span>
            </a>
          </div>
        </div>
      </Container>
    </section>
  );
}
