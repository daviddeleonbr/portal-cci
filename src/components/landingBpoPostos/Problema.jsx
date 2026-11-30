// IDENTIFICAÇÃO DO PROBLEMA — três blocos em sequência:
//  1. DepoisDoExpediente  — o que sobra pra fazer quando o posto fecha.
//  2. NarrativaDivergencia — fundo escuro, rolagem horizontal presa (desktop):
//     o caixa informa → o extrato mostra outra coisa → alguém precisa achar a origem.
//  3. Dependencia — rede de tarefas presa em um único ponto que fica indisponível
//     e depois é assumida por um processo estruturado.

import { useEffect, useRef, useState } from 'react';
import { motion, useInView, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { brl, useContagem, useMedia } from './util';
import { Container, IconeAlerta, IconeCheck, Ilustrativo, PainelUI, Rotulo, Selo } from './primitivos';

const SUAVE = [0.22, 1, 0.36, 1];

// ─── 1. Depois do expediente ─────────────────────────────────────────────
const SITUACOES = [
  { quando: 'Fim do turno', titulo: 'Caixas que precisam ser conferidos', texto: 'Cada turno entrega um fechamento. Alguém precisa abrir um por um e ver se o que foi informado bate com o que foi vendido.' },
  { quando: 'Fim do dia', titulo: 'Recebimentos que precisam ser comparados com os extratos', texto: 'Cartão, PIX e depósito caem no banco em dias e valores que nem sempre são os do caixa.' },
  { quando: 'Dia seguinte', titulo: 'Movimentações que precisam ser identificadas', texto: 'Um crédito sem origem, um valor a menos, uma tarifa. Cada linha sem explicação vira uma pendência.' },
  { quando: 'Todo dia', titulo: 'LMC que precisa de atenção e organização', texto: 'Entradas, saídas e estoques de cada combustível precisam estar registrados e coerentes com a operação.' },
  { quando: 'O tempo todo', titulo: 'Funcionários sobrecarregados com tarefas operacionais', texto: 'Quem deveria olhar para o posto passa o dia conferindo papel, planilha e sistema.' },
];

export function DepoisDoExpediente() {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 75%', 'end 60%'] });
  const altura = useTransform(scrollYProgress, [0, 1], ['0%', '100%']);

  return (
    <section id="problema" className="scroll-mt-16 bg-[#F7F7F7] py-16 sm:py-28">
      <Container className="grid gap-9 sm:gap-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-20">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <Rotulo>Depois que o posto fecha</Rotulo>
          <h2 className="font-display mt-5 text-[2rem] font-bold leading-[1.08] tracking-[-0.03em] text-[#0D1117] sm:text-[2.6rem] lg:text-[3rem]">
            Você sabe o que acontece depois que o expediente termina?
          </h2>
          <p className="mt-6 max-w-md text-[1.02rem] leading-relaxed text-[#22262B]/75">
            A bomba para, a pista esvazia — e começa um trabalho que quase ninguém vê.
          </p>
        </div>

        <div ref={ref} className="relative pl-7 sm:pl-10">
          {/* Fio que acompanha a rolagem */}
          <span className="absolute left-[5px] top-2 bottom-2 w-px bg-[#0D1117]/10 sm:left-[9px]" aria-hidden="true" />
          <motion.span style={{ height: altura }} className="absolute left-[5px] top-2 w-px bg-[#0E766D] sm:left-[9px]" aria-hidden="true" />
          <ol className="space-y-8 sm:space-y-10">
            {SITUACOES.map((s, i) => (
              <motion.li
                key={s.titulo}
                initial={{ opacity: 0.4 }}
                whileInView={{ opacity: 1 }}
                viewport={{ margin: '-12% 0px -22% 0px' }}
                transition={{ duration: 0.5 }}
                className="relative"
              >
                <span className="absolute -left-7 top-[7px] h-[11px] w-[11px] rounded-full border-2 border-[#0E766D] bg-[#F7F7F7] sm:-left-10" aria-hidden="true" />
                <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#0E766D]">
                  {String(i + 1).padStart(2, '0')} · {s.quando}
                </p>
                <h3 className="font-display mt-2 text-xl font-semibold leading-snug tracking-[-0.015em] text-[#0D1117] sm:text-[1.45rem]">{s.titulo}</h3>
                <p className="mt-2 max-w-xl text-[0.98rem] leading-relaxed text-[#22262B]/70">{s.texto}</p>
              </motion.li>
            ))}
          </ol>

          <blockquote className="mt-10 border-t sm:mt-14 border-[#0D1117]/10 pt-8">
            <p className="font-display text-[1.35rem] font-semibold leading-snug tracking-[-0.02em] text-[#0D1117] sm:text-[1.7rem]">
              O problema não é apenas realizar essas atividades. É manter tudo funcionando corretamente,{' '}
              <span className="bg-[linear-gradient(transparent_62%,#FCB61A_62%)]">todos os dias</span>, sem deixar pendências se acumularem.
            </p>
          </blockquote>
        </div>
      </Container>
    </section>
  );
}

// ─── 2. Um caixa fechado não significa um caixa conferido ────────────────
const TOTAL_CAIXA = 18640;
const TOTAL_EXTRATO = 18412.3;
const CATEGORIAS = ['Vendas', 'Recebimentos', 'Cartões', 'Dinheiro', 'Movimentações bancárias'];
// Quais categorias acendem em cada cena.
const ACESAS = [[0, 1], [1, 2, 3, 4], [0, 1, 2, 3, 4]];

function LinhaValor({ rotulo, valor, sub, fraco = false }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <span className="min-w-0">
        <span className={`block truncate text-[13px] ${fraco ? 'text-[#F7F7F7]/45' : 'text-[#F7F7F7]/80'}`}>{rotulo}</span>
        {sub && <span className="block font-mono text-[10px] text-[#F7F7F7]/35">{sub}</span>}
      </span>
      <span className={`shrink-0 font-mono text-[13px] tabular-nums ${fraco ? 'text-[#F7F7F7]/45' : 'text-[#F7F7F7]'}`}>{valor}</span>
    </div>
  );
}

function CenaCaixa({ ativa }) {
  return (
    <PainelUI escuro titulo="Fechamento de caixa" sub="INFORMADO PELO TURNO" status={<Selo escuro tipo="ok">Fechado</Selo>}>
      <div className="divide-y divide-[#F7F7F7]/[0.06] px-4">
        <LinhaValor rotulo="Dinheiro" valor={brl(4180)} />
        <LinhaValor rotulo="Cartões" valor={brl(11040)} />
        <LinhaValor rotulo="PIX" valor={brl(3420)} />
      </div>
      <div className="flex items-baseline justify-between border-t border-[#F7F7F7]/10 bg-[#F7F7F7]/[0.03] px-4 py-3.5">
        <span className="text-[12px] uppercase tracking-[0.12em] text-[#F7F7F7]/50">Total informado</span>
        <motion.span animate={{ scale: ativa ? [1, 1.06, 1] : 1 }} transition={{ duration: 0.6 }} className="font-mono text-lg font-semibold tabular-nums text-[#F7F7F7]">{brl(TOTAL_CAIXA)}</motion.span>
      </div>
    </PainelUI>
  );
}

function CenaExtrato({ ativa }) {
  const linhas = [
    { rotulo: 'Depósito em espécie', valor: brl(4180), sub: 'MESMO DIA' },
    { rotulo: 'Crédito de cartões', valor: brl(10850.8), sub: 'DIA SEGUINTE · LÍQUIDO' },
    { rotulo: 'PIX recebidos', valor: brl(3381.5), sub: 'MESMO DIA' },
  ];
  return (
    <PainelUI escuro titulo="Extrato bancário" sub="O QUE ENTROU NA CONTA" status={<Selo escuro>Não comparado</Selo>}>
      <div className="divide-y divide-[#F7F7F7]/[0.06] px-4">
        {linhas.map((l, i) => (
          <motion.div key={l.rotulo} animate={{ opacity: ativa ? 1 : 0.35, x: ativa ? 0 : 14 }} transition={{ duration: 0.5, delay: ativa ? i * 0.12 : 0, ease: SUAVE }}>
            <LinhaValor {...l} />
          </motion.div>
        ))}
      </div>
      <div className="flex items-baseline justify-between border-t border-[#F7F7F7]/10 bg-[#F7F7F7]/[0.03] px-4 py-3.5">
        <span className="text-[12px] uppercase tracking-[0.12em] text-[#F7F7F7]/50">Total creditado</span>
        <span className="font-mono text-lg font-semibold tabular-nums text-[#FCB61A]">{brl(TOTAL_EXTRATO)}</span>
      </div>
    </PainelUI>
  );
}

function CenaOrigem({ ativa, parado, compacto = false }) {
  const diferenca = useContagem(TOTAL_CAIXA - TOTAL_EXTRATO, ativa, { parado });
  const pontos = ['Venda no cartão com crédito em outro dia', 'Taxa descontada pela operadora', 'PIX que caiu em outra conta', 'Lançamento feito no caixa errado'];
  return (
    <PainelUI escuro titulo="Conferência" sub="CAIXA × EXTRATO" status={<Selo escuro tipo="alerta">Diferença</Selo>}>
      <div className={`grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pt-4 ${compacto ? 'hidden' : 'grid'}`}>
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#F7F7F7]/40">Caixa</p>
          <p className="font-mono text-[13px] tabular-nums text-[#F7F7F7]">{brl(TOTAL_CAIXA)}</p>
        </div>
        <span className="font-mono text-[#F7F7F7]/40" aria-hidden="true">−</span>
        <div className="text-right">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#F7F7F7]/40">Extrato</p>
          <p className="font-mono text-[13px] tabular-nums text-[#F7F7F7]">{brl(TOTAL_EXTRATO)}</p>
        </div>
      </div>
      <div className={`mx-4 rounded-xl bg-[#FCB61A] px-4 py-3 text-[#0D1117] ${compacto ? 'mt-4' : 'mt-3'}`}>
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] opacity-70">Sem explicação</p>
        <p className="font-mono text-2xl font-semibold tabular-nums">{brl(diferenca)}</p>
      </div>
      <p className="px-4 pt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-[#F7F7F7]/40">De onde pode ter vindo</p>
      <ul className="px-4 pb-4 pt-1.5">
        {pontos.map((p, i) => (
          <motion.li key={p} animate={{ opacity: ativa ? 1 : 0.2 }} transition={{ duration: 0.4, delay: ativa ? 0.5 + i * 0.14 : 0 }} className="flex items-center gap-2.5 py-1 text-[12.5px] text-[#F7F7F7]/75">
            <span className="h-3.5 w-3.5 shrink-0 rounded-[4px] border border-[#F7F7F7]/30" aria-hidden="true" />
            {p}
          </motion.li>
        ))}
      </ul>
    </PainelUI>
  );
}

const CENAS = [
  { n: '01', titulo: 'O caixa informa um valor.', texto: 'O turno termina, o operador fecha e o sistema registra um total. Até aqui, parece resolvido.', Visual: CenaCaixa },
  { n: '02', titulo: 'O extrato bancário apresenta uma movimentação diferente.', texto: 'O dinheiro entra na conta em outro ritmo: crédito de cartão no dia seguinte, valores líquidos, PIX em horários diferentes.', Visual: CenaExtrato },
  { n: '03', titulo: 'O financeiro precisa identificar e conferir a origem da diferença.', texto: 'Alguém tem que abrir venda por venda, recebimento por recebimento, até encontrar onde está cada centavo.', Visual: CenaOrigem },
];

function Categorias({ cena }) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="O que precisa ser conferido">
      {CATEGORIAS.map((c, i) => {
        const acesa = ACESAS[cena].includes(i);
        return (
          <li key={c} className={`rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.1em] transition-colors duration-500 ${acesa ? 'border-[#0E766D] bg-[#0E766D]/25 text-[#F7F7F7]' : 'border-[#F7F7F7]/10 text-[#F7F7F7]/30'}`}>
            {c}
          </li>
        );
      })}
    </ul>
  );
}

function CabecalhoNarrativa() {
  return (
    <>
      <Rotulo escuro>Nos bastidores</Rotulo>
      <h2 className="font-display mt-5 max-w-3xl text-[2rem] font-bold leading-[1.06] tracking-[-0.03em] text-[#F7F7F7] sm:text-[2.6rem] lg:text-[3.1rem]">
        Um caixa fechado não significa um caixa <span className="text-[#FCB61A]">conferido.</span>
      </h2>
    </>
  );
}

// Desktop: seção alta com palco preso; a rolagem vertical move a faixa na horizontal.
function NarrativaHorizontal() {
  const ref = useRef(null);
  const [cena, setCena] = useState(0);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  // Faixa em degraus: cada cena fica parada um trecho da rolagem antes de dar lugar à próxima.
  const x = useTransform(scrollYProgress, [0, 0.22, 0.38, 0.6, 0.76, 1], ['0%', '0%', '-33.333%', '-33.333%', '-66.667%', '-66.667%']);
  const barra = useTransform(scrollYProgress, [0, 1], ['4%', '100%']);
  useMotionValueEvent(scrollYProgress, 'change', (v) => {
    const nova = v < 0.3 ? 0 : v < 0.68 ? 1 : 2;
    setCena(c => (c === nova ? c : nova));
  });

  return (
    <section ref={ref} className="relative h-[320vh] bg-[#0D1117]" aria-label="Um caixa fechado não significa um caixa conferido">
      <div className="sticky top-0 flex h-screen flex-col justify-center overflow-hidden py-20">
        <Container>
          <div className="flex items-end justify-between gap-8">
            <div><CabecalhoNarrativa /></div>
            <div className="hidden shrink-0 pb-2 xl:block"><Ilustrativo escuro /></div>
          </div>
          <div className="mt-6 flex items-center gap-6">
            <Categorias cena={cena} />
          </div>
        </Container>

        <div className="mt-8">
          <motion.div style={{ x }} className="flex w-[300%]">
            {CENAS.map((c, i) => (
              <div key={c.n} className="w-1/3">
                <Container className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-14">
                  <motion.div animate={{ opacity: cena === i ? 1 : 0.25 }} transition={{ duration: 0.4 }}>
                    <p className="font-display text-[5.5rem] font-bold leading-none tracking-[-0.05em] text-[#F7F7F7]/[0.08]">{c.n}</p>
                    <h3 className="font-display -mt-6 text-[1.9rem] font-semibold leading-[1.15] tracking-[-0.02em] text-[#F7F7F7]">{c.titulo}</h3>
                    <p className="mt-4 max-w-md text-base leading-relaxed text-[#F7F7F7]/65">{c.texto}</p>
                  </motion.div>
                  <motion.div animate={{ opacity: cena === i ? 1 : 0.3, scale: cena === i ? 1 : 0.96 }} transition={{ duration: 0.5, ease: SUAVE }} className="max-w-[440px]">
                    <c.Visual ativa={cena === i} />
                  </motion.div>
                </Container>
              </div>
            ))}
          </motion.div>
        </div>

        <Container className="mt-10">
          <div className="h-px w-full bg-[#F7F7F7]/10">
            <motion.div style={{ width: barra }} className="-mt-px h-[2px] bg-[#FCB61A]" />
          </div>
        </Container>
      </div>
    </section>
  );
}

// Tablet / movimento reduzido: as três cenas empilhadas, cada uma acende ao entrar.
function CenaEmpilhada({ c, i, parado }) {
  const ref = useRef(null);
  const visivel = useInView(ref, { amount: 0.45, once: true });
  return (
    <li ref={ref} className="relative pl-9">
      <span className={`absolute left-0 top-0 grid h-6 w-6 place-items-center rounded-full font-mono text-[10px] transition-colors duration-500 ${visivel ? 'bg-[#FCB61A] text-[#0D1117]' : 'bg-[#F7F7F7]/10 text-[#F7F7F7]/50'}`}>{c.n}</span>
      <h3 className="font-display text-[1.3rem] font-semibold leading-snug tracking-[-0.02em] text-[#F7F7F7]">{c.titulo}</h3>
      <p className="mt-2 text-[0.96rem] leading-relaxed text-[#F7F7F7]/65">{c.texto}</p>
      <div className="mt-5 max-w-[440px]"><c.Visual ativa={visivel} parado={parado} /></div>
      {i === CENAS.length - 1 && <div className="mt-4"><Ilustrativo escuro /></div>}
    </li>
  );
}

function NarrativaEmpilhada({ parado }) {
  return (
    <section className="bg-[#0D1117] py-20 sm:py-24">
      <Container>
        <CabecalhoNarrativa />
        <div className="mt-6"><Categorias cena={2} /></div>
        <ol className="relative mt-12 space-y-12">
          <span className="absolute bottom-6 left-[11px] top-6 w-px bg-[#F7F7F7]/10" aria-hidden="true" />
          {CENAS.map((c, i) => <CenaEmpilhada key={c.n} c={c} i={i} parado={parado} />)}
        </ol>
      </Container>
    </section>
  );
}

// Celular: as três cenas viram um carrossel de ARRASTAR — rolagem horizontal
// nativa do aparelho, com encaixe (scroll-snap). Mantém a narrativa lado a lado
// do desktop em 1 tela, em vez de três blocos empilhados. A cena só anima
// quando chega a vez dela.
function NarrativaCarrossel({ parado }) {
  const secaoRef = useRef(null);
  const trilhoRef = useRef(null);
  const naTela = useInView(secaoRef, { amount: 0.3, once: true });
  const [cena, setCena] = useState(0);
  const [vista, setVista] = useState(0); // maior cena já alcançada

  const passoPx = () => {
    const el = trilhoRef.current;
    const a = el?.children[0];
    const b = el?.children[1];
    return a && b ? b.offsetLeft - a.offsetLeft : 1;
  };
  const aoRolar = () => {
    const el = trilhoRef.current;
    if (!el) return;
    // No fim do trilho a última cena não chega a encostar na esquerda: conta como ela.
    const noFim = el.scrollLeft + el.clientWidth >= el.scrollWidth - 8;
    const i = noFim ? CENAS.length - 1 : Math.max(0, Math.round(el.scrollLeft / passoPx()));
    setCena(c => (c === i ? c : i));
    setVista(v => Math.max(v, i));
  };
  const irPara = (i) => trilhoRef.current?.scrollTo({ left: i * passoPx(), behavior: parado ? 'auto' : 'smooth' });

  return (
    <section ref={secaoRef} className="overflow-hidden bg-[#0D1117] py-16">
      <Container>
        <CabecalhoNarrativa />
        <div className="mt-5"><Categorias cena={cena} /></div>
      </Container>

      <div
        ref={trilhoRef}
        onScroll={aoRolar}
        tabIndex={0}
        role="group"
        aria-label="Três cenas: arraste para o lado para avançar"
        className="mt-7 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain scroll-px-5 px-5 pb-1 [scrollbar-width:none] focus-visible:outline-none [&::-webkit-scrollbar]:hidden"
      >
        {CENAS.map((c, i) => (
          <article
            key={c.n}
            aria-label={`Cena ${i + 1} de ${CENAS.length}`}
            className={`flex w-[86%] shrink-0 snap-start flex-col rounded-3xl border p-3.5 transition-colors duration-500 ${cena === i ? 'border-[#F7F7F7]/15 bg-[#F7F7F7]/[0.05]' : 'border-[#F7F7F7]/[0.07] bg-[#F7F7F7]/[0.02]'}`}
          >
            <p className="font-mono text-[11px] tracking-[0.1em] text-[#FCB61A]">{c.n} <span className="text-[#F7F7F7]/30">/ 03</span></p>
            <div className="mt-3"><c.Visual ativa={naTela && vista >= i} parado={parado} compacto /></div>
            <h3 className="font-display mt-4 text-[1.18rem] font-semibold leading-snug tracking-[-0.02em] text-[#F7F7F7]">{c.titulo}</h3>
            <p className="mt-2 text-[0.92rem] leading-relaxed text-[#F7F7F7]/65">{c.texto}</p>
          </article>
        ))}
      </div>

      <Container className="mt-3 flex items-center justify-between gap-4">
        <div className="-ml-3 flex items-center" role="group" aria-label="Ir para a cena">
          {CENAS.map((c, i) => (
            <button
              key={c.n}
              type="button"
              onClick={() => irPara(i)}
              aria-label={`Cena ${i + 1}`}
              aria-current={cena === i}
              className="grid h-11 w-9 place-items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FCB61A]"
            >
              <span className={`h-1.5 rounded-full transition-all duration-300 ${cena === i ? 'w-6 bg-[#FCB61A]' : 'w-1.5 bg-[#F7F7F7]/30'}`} />
            </button>
          ))}
        </div>
        {vista === 0
          ? <p className="lp-arraste font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#F7F7F7]/60">Arraste para o lado <span aria-hidden="true">→</span></p>
          : <Ilustrativo escuro />}
      </Container>
    </section>
  );
}

export function NarrativaDivergencia() {
  const reduzido = !!useReducedMotion();
  // Palco preso só com largura E altura suficientes pra cena caber inteira.
  const cabe = useMedia('(min-width: 1024px) and (min-height: 700px)');
  const celular = !useMedia('(min-width: 640px)');
  if (cabe && !reduzido) return <NarrativaHorizontal />;
  if (celular) return <NarrativaCarrossel parado={reduzido} />;
  return <NarrativaEmpilhada parado={reduzido} />;
}

// ─── 3. Dependência operacional ──────────────────────────────────────────
// Coordenadas em % do quadro. `raia` = para qual rotina a tarefa vai no fim.
const TAREFAS = [
  { id: 't1', nome: 'Fechamento de caixa', x: 24, y: 4, raia: 0 },
  { id: 't2', nome: 'Cartões e PIX', x: 50, y: 18, raia: 1 },
  { id: 't3', nome: 'Extratos bancários', x: 76, y: 4, raia: 1 },
  { id: 't4', nome: 'Sangrias e depósitos', x: 24, y: 96, raia: 0 },
  { id: 't5', nome: 'Pendências do dia', x: 50, y: 82, raia: 1 },
  { id: 't6', nome: 'Registros do LMC', x: 76, y: 96, raia: 2 },
];
const RAIAS = [
  { nome: 'Fechamento', x: 18, y: 50 },
  { nome: 'Conciliação', x: 50, y: 50 },
  { nome: 'LMC', x: 82, y: 50 },
];
const CENTRO = { x: 50, y: 50 };
const PASSOS = [
  { curto: 'Concentrado', titulo: 'Tudo em um único ponto', texto: 'Fechamento, extrato, cartões, LMC: todas as rotinas passam pela mesma pessoa.' },
  { curto: 'Indisponível', titulo: 'O ponto fica indisponível', texto: 'Férias, atestado, desligamento. O fluxo para e as pendências começam a se acumular.' },
  { curto: 'Estruturado', titulo: 'Uma equipe assume por processo', texto: 'Cada rotina tem responsável, sequência e conferência. O trabalho não depende mais de alguém específico.' },
];

function RedeDependencia({ passo }) {
  const quebrado = passo === 1;
  const estruturado = passo === 2;
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[560px] sm:aspect-[5/4]">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
        {/* Trilho do processo (aparece no fim) */}
        <motion.line
          x1={RAIAS[0].x} y1="50" x2={RAIAS[2].x} y2="50"
          stroke="#0E766D" strokeWidth="2" vectorEffect="non-scaling-stroke"
          initial={false} animate={{ pathLength: estruturado ? 1 : 0, opacity: estruturado ? 0.5 : 0 }} transition={{ duration: 0.8, ease: SUAVE }}
        />
        {TAREFAS.map((t, i) => {
          const alvo = estruturado ? RAIAS[t.raia] : CENTRO;
          return (
            <motion.line
              key={t.id}
              x1={t.x} y1={t.y}
              initial={false}
              animate={{ x2: alvo.x, y2: alvo.y, stroke: quebrado ? '#FCB61A' : '#0E766D', opacity: quebrado ? 0.55 : 0.9 }}
              transition={{ duration: 0.8, delay: i * 0.04, ease: SUAVE }}
              strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinecap="round"
              strokeDasharray={quebrado ? '2 7' : '6 6'}
              className={quebrado ? '' : 'lp-fluxo'}
            />
          );
        })}
      </svg>

      {/* Tarefas */}
      {TAREFAS.map((t, i) => (
        <div key={t.id} style={{ left: `${t.x}%`, top: `${t.y}%` }} className="absolute -translate-x-1/2 -translate-y-1/2">
          <motion.div
            initial={false}
            animate={{ y: quebrado ? [0, -2, 0] : 0 }}
            transition={quebrado ? { duration: 1.6, repeat: Infinity, delay: i * 0.15 } : { duration: 0.3 }}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-[10.5px] font-medium transition-colors duration-500 sm:px-3 sm:text-[12px] ${quebrado ? 'border-[#FCB61A] bg-[#FFF6DC] text-[#0D1117]' : 'border-[#0D1117]/10 bg-[#FFFFFF] text-[#0D1117]'}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full transition-colors duration-500 ${quebrado ? 'bg-[#FCB61A]' : 'bg-[#0E766D]'}`} aria-hidden="true" />
            {t.nome}
            {quebrado && <span className="hidden font-mono text-[9px] uppercase tracking-wider text-[#8a6200] sm:inline">parado</span>}
          </motion.div>
        </div>
      ))}

      {/* Ponto único (passos 0 e 1) */}
      <motion.div
        initial={false}
        animate={{ opacity: estruturado ? 0 : 1, scale: estruturado ? 0.5 : 1 }}
        transition={{ duration: 0.5, ease: SUAVE }}
        style={{ left: '50%', top: '50%' }}
        className="absolute -translate-x-1/2 -translate-y-1/2"
        aria-hidden={estruturado}
      >
        <div className={`relative grid h-[92px] w-[92px] place-items-center rounded-full border-2 text-center transition-colors duration-500 sm:h-[112px] sm:w-[112px] ${quebrado ? 'border-dashed border-[#22262B]/30 bg-[#EDEDED] text-[#22262B]/50' : 'border-[#0E766D] bg-[#0E766D] text-[#F7F7F7]'}`}>
          {!quebrado && <span className="lp-pulso absolute inset-0 rounded-full border border-[#0E766D]" aria-hidden="true" />}
          <span>
            <span className="block font-display text-[13px] font-semibold leading-tight sm:text-[15px]">{quebrado ? 'Indisponível' : 'Uma pessoa'}</span>
            <span className="mt-0.5 block font-mono text-[9.5px] uppercase tracking-[0.1em] opacity-70">{quebrado ? 'fluxo parado' : 'faz tudo'}</span>
          </span>
        </div>
      </motion.div>

      {/* Processo estruturado (passo 2) */}
      {RAIAS.map((r, i) => (
        <motion.div
          key={r.nome}
          initial={false}
          animate={{ opacity: estruturado ? 1 : 0, scale: estruturado ? 1 : 0.6 }}
          transition={{ duration: 0.5, delay: estruturado ? 0.25 + i * 0.1 : 0, ease: SUAVE }}
          style={{ left: `${r.x}%`, top: `${r.y}%` }}
          className="absolute -translate-x-1/2 -translate-y-1/2"
          aria-hidden={!estruturado}
        >
          <div className="whitespace-nowrap rounded-xl bg-[#0D1117] px-2.5 py-2.5 text-center text-[#F7F7F7] shadow-[0_14px_30px_-14px_rgba(13,17,23,0.7)] sm:px-4 sm:py-3">
            <span className="block font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#FCB61A]">Rotina {String(i + 1).padStart(2, '0')}</span>
            <span className="block font-display text-[12px] font-semibold sm:text-[14px]">{r.nome}</span>
          </div>
        </motion.div>
      ))}
      <motion.p
        initial={false}
        animate={{ opacity: estruturado ? 1 : 0, y: estruturado ? 0 : 6 }}
        transition={{ duration: 0.5, delay: estruturado ? 0.6 : 0 }}
        style={{ left: '50%', top: '31%' }}
        className="absolute -translate-x-1/2 whitespace-nowrap rounded-full bg-[#0E766D] px-3 py-1 font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#F7F7F7] sm:text-[10.5px]"
        aria-hidden={!estruturado}
      >
        Equipe CCI · processo padronizado
      </motion.p>
    </div>
  );
}

export function Dependencia() {
  const reduzido = !!useReducedMotion();
  const ref = useRef(null);
  const visivel = useInView(ref, { amount: 0.5, once: true });
  const [passo, setPasso] = useState(0);
  const [manual, setManual] = useState(false);

  // Conta a história sozinha 1x quando entra na tela; um toque assume o controle.
  useEffect(() => {
    if (!visivel || manual || reduzido) return undefined;
    const ts = [setTimeout(() => setPasso(1), 2600), setTimeout(() => setPasso(2), 5600)];
    return () => ts.forEach(clearTimeout);
  }, [visivel, manual, reduzido]);

  const escolher = (i) => { setManual(true); setPasso(i); };

  return (
    <section className="overflow-hidden bg-[#FFFFFF] py-16 sm:py-28">
      <Container className="grid items-center gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
        <div>
          <Rotulo>Dependência operacional</Rotulo>
          <h2 className="font-display mt-5 text-[2rem] font-bold leading-[1.08] tracking-[-0.03em] text-[#0D1117] sm:text-[2.6rem] lg:text-[2.9rem]">
            Seu financeiro não deveria depender de uma única pessoa.
          </h2>
          <p className="mt-5 max-w-lg text-[1.02rem] leading-relaxed text-[#22262B]/75">
            Quando só uma pessoa sabe fechar o caixa, conferir o banco e cuidar do LMC, a rotina inteira fica na mão dela — e para junto com ela.
          </p>

          {/* Desktop: lista de etapas ao lado da rede */}
          <ol className="mt-8 hidden space-y-2 lg:block">
            {PASSOS.map((p, i) => {
              const ativo = passo === i;
              return (
                <li key={p.titulo}>
                  <button
                    type="button"
                    onClick={() => escolher(i)}
                    aria-pressed={ativo}
                    className={`flex w-full items-start gap-4 rounded-2xl border px-4 py-3.5 text-left transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E766D] ${ativo ? 'border-[#0D1117] bg-[#0D1117] text-[#F7F7F7]' : 'border-[#0D1117]/10 text-[#0D1117] hover:border-[#0D1117]/30'}`}
                  >
                    <span className={`mt-0.5 font-mono text-[11px] ${ativo ? 'text-[#FCB61A]' : 'text-[#22262B]/45'}`}>{String(i + 1).padStart(2, '0')}</span>
                    <span>
                      <span className="block font-display text-[1.02rem] font-semibold leading-snug">{p.titulo}</span>
                      {ativo && <span className="mt-1 block text-[0.9rem] leading-relaxed text-[#F7F7F7]/70">{p.texto}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

        <div ref={ref}>
          {/* Celular: seletor colado na rede (controle e efeito na mesma tela, sem pular layout) */}
          <div className="mb-6 grid grid-cols-3 gap-1.5 lg:hidden" role="group" aria-label="Etapas da demonstração">
            {PASSOS.map((p, i) => {
              const ativo = passo === i;
              return (
                <button
                  key={p.curto}
                  type="button"
                  onClick={() => escolher(i)}
                  aria-pressed={ativo}
                  className={`flex min-h-12 flex-col items-center justify-center rounded-xl border px-1 text-center transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E766D] ${ativo ? 'border-[#0D1117] bg-[#0D1117] text-[#F7F7F7]' : 'border-[#0D1117]/12 text-[#22262B]/70'}`}
                >
                  <span className={`font-mono text-[10px] leading-none ${ativo ? 'text-[#FCB61A]' : 'text-[#22262B]/40'}`}>{String(i + 1).padStart(2, '0')}</span>
                  <span className="mt-1 text-[12.5px] font-semibold leading-none">{p.curto}</span>
                </button>
              );
            })}
          </div>

          <RedeDependencia passo={passo} />

          <div className="mt-6 min-h-[112px] lg:hidden" aria-live="polite">
            <p className="font-display text-[1.12rem] font-semibold leading-snug tracking-[-0.015em] text-[#0D1117]">{PASSOS[passo].titulo}</p>
            <p className="mt-1.5 text-[0.95rem] leading-relaxed text-[#22262B]/75">{PASSOS[passo].texto}</p>
          </div>

          <p className="mt-6 hidden items-center justify-center gap-2 text-center text-[12.5px] text-[#22262B]/60 lg:flex" aria-live="polite">
            {passo === 1 ? <IconeAlerta className="h-3.5 w-3.5 text-[#b37d00]" /> : <IconeCheck className="h-3.5 w-3.5 text-[#0E766D]" />}
            {passo === 0 && 'Enquanto essa pessoa está lá, tudo anda.'}
            {passo === 1 && 'Sem ela, ninguém sabe por onde continuar.'}
            {passo === 2 && 'Com processo, a rotina continua — independente de quem esteja no dia.'}
          </p>
        </div>
      </Container>
    </section>
  );
}
