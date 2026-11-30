// TRANSFORMAÇÃO (antes/depois com morphing) · COMO FUNCIONA (linha do tempo
// guiada pela rolagem) · PARA QUEM É · DIFERENCIAL.

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { MENSAGENS } from './config';
import { useMedia } from './util';
import { BotaoWhats, Container, IconeCheck, Rotulo } from './primitivos';

const SUAVE = [0.22, 1, 0.36, 1];

// ─── Transformação ───────────────────────────────────────────────────────
// Cada peça existe nos dois estados: solta/torta (antes) e como linha de uma
// lista conferida (depois). O MESMO elemento viaja de um para o outro.
const PECAS = [
  { antes: 'Caixa do turno 2 sem conferir', depois: 'Fechamentos de caixa', estado: 'Conferidos', x: 2, y: 4, r: -7, w: 62 },
  { antes: 'Extrato baixado, não comparado', depois: 'Extratos bancários', estado: 'Conciliados', x: 36, y: 20, r: 5, w: 62 },
  { antes: 'Diferença de PIX sem origem', depois: 'Divergências', estado: 'Apontadas', x: 4, y: 38, r: 4, w: 58 },
  { antes: 'planilha_final_v3.xlsx', depois: 'Registros', estado: 'Padronizados', x: 42, y: 52, r: -6, w: 50 },
  { antes: 'LMC para revisar', depois: 'LMC', estado: 'Organizado', x: 8, y: 68, r: -3, w: 44 },
  { antes: 'Só uma pessoa sabe fazer', depois: 'Responsável pela rotina', estado: 'Equipe CCI', x: 34, y: 84, r: 6, w: 60 },
];
const LISTA_ANTES = ['Rotinas acumuladas', 'Pendências de conferência', 'Informações espalhadas', 'Dependência operacional', 'Falta de padronização'];
const LISTA_DEPOIS = ['Rotinas estruturadas', 'Conferências organizadas', 'Processos padronizados', 'Equipe especializada', 'Maior previsibilidade operacional'];

function Morph({ depois }) {
  const passo = 100 / PECAS.length;
  // No celular as peças soltas ficam mais largas (senão o texto corta).
  const estreito = !useMedia('(min-width: 640px)');
  const solta = (p) => {
    const x = estreito ? p.x * 0.55 : p.x;
    const w = estreito ? Math.min(100 - x, p.w * 1.4) : p.w;
    return { left: `${x}%`, top: `${p.y}%`, width: `${w}%`, rotate: estreito ? p.r * 0.6 : p.r };
  };
  return (
    <div className="relative h-[372px] w-full sm:h-[430px]">
      {/* Moldura da lista (só no depois) */}
      <motion.div
        initial={false}
        animate={{ opacity: depois ? 1 : 0, scale: depois ? 1 : 0.97 }}
        transition={{ duration: 0.6, ease: SUAVE }}
        className="absolute -inset-3 rounded-3xl border border-[#F7F7F7]/10 bg-[#F7F7F7]/[0.03]"
        aria-hidden="true"
      />
      {PECAS.map((p, i) => (
        <motion.div
          key={p.depois}
          initial={false}
          animate={depois
            ? { left: '0%', top: `${i * passo}%`, width: '100%', rotate: 0 }
            : solta(p)}
          transition={{ duration: 0.95, delay: i * 0.06, ease: SUAVE }}
          style={{ height: `calc(${passo}% - 8px)` }}
          className={`absolute flex items-center justify-between gap-3 rounded-xl px-3.5 transition-colors duration-700 ${depois ? 'bg-[#F7F7F7] text-[#0D1117]' : 'border border-dashed border-[#FCB61A]/60 bg-[#22262B] text-[#F7F7F7]/85 shadow-[0_18px_30px_-18px_rgba(0,0,0,0.9)]'}`}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={depois ? 'd' : 'a'}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}
              className={`min-w-0 truncate text-[12.5px] sm:text-[13.5px] ${depois ? 'font-semibold' : 'font-mono'}`}
            >
              {depois ? p.depois : p.antes}
            </motion.span>
          </AnimatePresence>
          {depois && (
            <motion.span
              initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.6 + i * 0.06 }}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#0E766D] px-2 py-1 text-[10.5px] font-semibold text-[#F7F7F7]"
            >
              <IconeCheck className="h-3 w-3" />
              {p.estado}
            </motion.span>
          )}
        </motion.div>
      ))}
    </div>
  );
}

export function Transformacao() {
  const reduzido = !!useReducedMotion();
  const ref = useRef(null);
  const visivel = useInView(ref, { amount: 0.5, once: true });
  const [depois, setDepois] = useState(reduzido);
  const [manual, setManual] = useState(false);

  // Mostra o "antes" por um instante e transforma sozinho (1x).
  useEffect(() => {
    if (!visivel || manual || reduzido) return undefined;
    const t = setTimeout(() => setDepois(true), 1900);
    return () => clearTimeout(t);
  }, [visivel, manual, reduzido]);

  const escolher = (v) => { setManual(true); setDepois(v); };
  const lista = depois ? LISTA_DEPOIS : LISTA_ANTES;

  // Ordem no celular: título + seletor → animação → lista (o seletor e o que ele
  // muda cabem juntos na tela). No desktop a lista volta pra coluna do título.
  return (
    <section className="overflow-hidden bg-[#1F2B3A] py-16 sm:py-28">
      <Container className="grid gap-x-20 gap-y-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-y-7">
        <div className="lg:col-start-1 lg:row-start-1 lg:self-end">
          <Rotulo escuro>A transformação</Rotulo>
          <h2 className="font-display mt-5 text-[2rem] font-bold leading-[1.08] tracking-[-0.03em] text-[#F7F7F7] sm:text-[2.6rem] lg:text-[2.9rem]">
            As mesmas rotinas. Agora com processo.
          </h2>

          <div className="mt-7 flex rounded-full border border-[#F7F7F7]/15 p-1 sm:inline-flex lg:mt-8" role="group" aria-label="Comparar antes e depois">
            {[['Antes', false], ['Depois', true]].map(([nome, v]) => (
              <button
                key={nome}
                type="button"
                onClick={() => escolher(v)}
                aria-pressed={depois === v}
                className={`min-h-11 flex-1 rounded-full px-6 text-sm font-semibold transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FCB61A] sm:flex-none ${depois === v ? (v ? 'bg-[#FCB61A] text-[#0D1117]' : 'bg-[#F7F7F7] text-[#0D1117]') : 'text-[#F7F7F7]/60 hover:text-[#F7F7F7]'}`}
              >
                {nome}
              </button>
            ))}
          </div>
        </div>

        <div ref={ref} className="px-3 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-center">
          <Morph depois={depois} />
        </div>

        <ul className="space-y-2 lg:col-start-1 lg:row-start-2 lg:space-y-2.5 lg:self-start" aria-live="polite">
          {lista.map((l, i) => (
            <motion.li
              key={l}
              initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4, delay: i * 0.05 }}
              className="flex items-center gap-3 text-[0.98rem] text-[#F7F7F7]/85 lg:text-[1.02rem]"
            >
              <span className={`h-px w-5 shrink-0 ${depois ? 'bg-[#FCB61A]' : 'bg-[#F7F7F7]/30'}`} aria-hidden="true" />
              {l}
            </motion.li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

// ─── Como funciona a contratação ─────────────────────────────────────────
const ETAPAS = [
  { n: '01', titulo: 'Diagnóstico inicial', texto: 'Entendemos a estrutura operacional e financeira do posto.' },
  { n: '02', titulo: 'Configuração dos processos', texto: 'Alinhamos sistemas, acessos, informações e responsabilidades.' },
  { n: '03', titulo: 'Início da operação', texto: 'Nossa equipe começa a executar as atividades contratadas.' },
  { n: '04', titulo: 'Acompanhamento contínuo', texto: 'As rotinas passam a seguir um processo estruturado e recorrente.' },
];

function Etapa({ e }) {
  const ref = useRef(null);
  // "Acende" quando cruza o meio da tela e permanece acesa.
  const passou = useInView(ref, { margin: '0px 0px -28% 0px', once: true });
  return (
    <li ref={ref} className="relative grid grid-cols-[44px_minmax(0,1fr)] gap-4 pb-9 last:pb-0 sm:grid-cols-[64px_minmax(0,1fr)] sm:gap-8 sm:pb-12">
      <span className={`relative z-10 grid h-11 w-11 place-items-center rounded-full border-2 font-mono text-[12px] font-semibold transition-colors duration-500 sm:h-16 sm:w-16 sm:text-sm ${passou ? 'border-[#0E766D] bg-[#0E766D] text-[#F7F7F7]' : 'border-[#0D1117]/15 bg-[#F7F7F7] text-[#22262B]/45'}`}>
        {e.n}
      </span>
      <div className={`pt-1.5 transition-opacity duration-500 sm:pt-3 ${passou ? 'opacity-100' : 'opacity-50'}`}>
        <h3 className="font-display text-[1.3rem] font-semibold leading-snug tracking-[-0.02em] text-[#0D1117] sm:text-[1.7rem]">{e.titulo}</h3>
        <p className="mt-2 max-w-lg text-[1.02rem] leading-relaxed text-[#22262B]/75">{e.texto}</p>
      </div>
    </li>
  );
}

export function ComoFunciona() {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 72%', 'end 72%'] });
  const escala = useTransform(scrollYProgress, [0, 1], [0, 1]);

  return (
    <section id="como-funciona" className="scroll-mt-16 bg-[#F7F7F7] py-16 sm:py-28">
      <Container className="grid gap-9 sm:gap-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-20">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <Rotulo>Como funciona a contratação</Rotulo>
          <h2 className="font-display mt-5 text-[2rem] font-bold leading-[1.08] tracking-[-0.03em] text-[#0D1117] sm:text-[2.6rem] lg:text-[2.9rem]">
            Você continua administrando seu posto. Nós cuidamos dessas rotinas.
          </h2>
          <div className="mt-8 hidden lg:block">
            <BotaoWhats mensagem={MENSAGENS.processo} origem="processo" variante="petroleo">Quero começar pelo diagnóstico</BotaoWhats>
          </div>
        </div>

        <div>
          <ol ref={ref} className="relative">
            <span className="absolute bottom-6 left-[21px] top-6 w-px bg-[#0D1117]/12 sm:left-[31px]" aria-hidden="true" />
            <motion.span style={{ scaleY: escala }} className="absolute bottom-6 left-[21px] top-6 w-px origin-top bg-[#0E766D] sm:left-[31px]" aria-hidden="true" />
            {ETAPAS.map(e => <Etapa key={e.n} e={e} />)}
          </ol>
          <div className="mt-10 lg:hidden">
            <BotaoWhats mensagem={MENSAGENS.processo} origem="processo" variante="petroleo" className="w-full sm:w-auto">Quero começar pelo diagnóstico</BotaoWhats>
          </div>
        </div>
      </Container>
    </section>
  );
}

// ─── Para quem é ─────────────────────────────────────────────────────────
const PERFIS = [
  { quem: 'Proprietários', texto: 'que querem reduzir a dependência de funcionários para essas rotinas.' },
  { quem: 'Grupos e redes', texto: 'que precisam padronizar os processos de suas unidades.' },
  { quem: 'Gestores', texto: 'que desejam mais organização operacional.' },
  { quem: 'Empresas', texto: 'que têm dificuldade em manter a rotina financeira em dia.' },
];

export function ParaQuem() {
  const fino = useMedia('(hover: hover)');
  const [ativo, setAtivo] = useState(0);
  return (
    <section className="bg-[#FFFFFF] py-16 sm:py-28">
      <Container>
        <div className="max-w-3xl">
          <Rotulo>Para quem é</Rotulo>
          <h2 className="font-display mt-5 text-[2rem] font-bold leading-[1.08] tracking-[-0.03em] text-[#0D1117] sm:text-[2.6rem] lg:text-[3rem]">
            Feito para quem vive a realidade de um posto de combustíveis.
          </h2>
        </div>
        <ul className="mt-8 border-b border-[#0D1117]/10 sm:mt-12">
          {PERFIS.map((p, i) => {
            const on = fino && ativo === i;
            return (
              <li
                key={p.quem}
                onMouseEnter={() => setAtivo(i)}
                className="group relative grid grid-cols-[28px_minmax(0,1fr)] gap-x-2 gap-y-1 border-t border-[#0D1117]/10 py-5 sm:grid-cols-[72px_minmax(0,0.8fr)_minmax(0,1.2fr)] sm:items-baseline sm:gap-6 sm:py-9"
              >
                <motion.span initial={false} animate={{ scaleX: on ? 1 : 0 }} transition={{ duration: 0.45, ease: SUAVE }} className="absolute left-0 top-[-1px] h-[2px] w-full origin-left bg-[#0E766D]" aria-hidden="true" />
                <span className="pt-2 font-mono text-[11px] text-[#22262B]/45 sm:pt-0">{String(i + 1).padStart(2, '0')}</span>
                <span className={`font-display text-[1.5rem] font-bold leading-tight tracking-[-0.03em] transition-colors duration-300 sm:text-[2.2rem] ${on ? 'text-[#0E766D]' : 'text-[#0D1117]'}`}>{p.quem}</span>
                <span className="col-start-2 text-[1rem] leading-relaxed text-[#22262B]/75 sm:col-start-auto sm:text-lg">{p.texto}</span>
              </li>
            );
          })}
        </ul>
      </Container>
    </section>
  );
}

// ─── Diferencial ─────────────────────────────────────────────────────────
const FICHA = [
  ['Segmento', 'Especialização em postos de combustíveis'],
  ['Conhecimento', 'Rotinas financeiras do segmento'],
  ['Método', 'Processos estruturados'],
  ['Operação', 'Orientada à organização e à conferência'],
  ['Atendimento', 'Especializado'],
];

export function Diferencial() {
  return (
    <section className="relative overflow-hidden bg-[#0D1117] py-16 sm:py-28">
      <svg viewBox="0 0 531 533" className="pointer-events-none absolute -bottom-24 -left-24 h-[520px] w-[520px] opacity-[0.07]" aria-hidden="true">
        <polygon points="0,37 218,37 218,250" fill="#FCB61A" />
        <polygon points="222,0 531,0 531,308" fill="#0E766D" />
        <polygon points="194,273 458,273 458,532" fill="#0E766D" />
      </svg>
      <Container className="relative grid gap-9 sm:gap-12 lg:grid-cols-2 lg:gap-20">
        <div>
          <Rotulo escuro>O diferencial da CCI</Rotulo>
          <h2 className="font-display mt-5 text-[2.1rem] font-bold leading-[1.05] tracking-[-0.035em] text-[#F7F7F7] sm:text-[2.9rem] lg:text-[3.4rem]">
            Não somos uma equipe financeira <span className="text-[#F7F7F7]/35 line-through decoration-[#FCB61A] decoration-[3px]">genérica.</span>
          </h2>
          <p className="mt-7 max-w-xl text-[1.05rem] leading-relaxed text-[#F7F7F7]/70 sm:text-lg">
            Postos de combustíveis possuem particularidades operacionais que exigem conhecimento específico. A CCI conhece essa realidade e estrutura seus processos considerando as rotinas, movimentações e necessidades desse segmento.
          </p>
        </div>
        <dl className="self-end border-t border-[#F7F7F7]/15">
          {FICHA.map(([k, v], i) => (
            <motion.div
              key={k}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.8 }}
              transition={{ duration: 0.5, delay: i * 0.07, ease: SUAVE }}
              className="grid grid-cols-[110px_minmax(0,1fr)] items-baseline gap-4 border-b border-[#F7F7F7]/15 py-4 sm:grid-cols-[150px_minmax(0,1fr)] sm:py-5"
            >
              <dt className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#FCB61A]">{k}</dt>
              <dd className="font-display text-[1.1rem] font-semibold leading-snug tracking-[-0.015em] text-[#F7F7F7] sm:text-[1.35rem]">{v}</dd>
            </motion.div>
          ))}
        </dl>
      </Container>
    </section>
  );
}
