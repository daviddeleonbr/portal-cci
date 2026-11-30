// SOLUÇÃO + OS TRÊS PILARES.
//
// Solucao: "É exatamente aqui que entra o BPO da CCI" — as três rotinas saem da
// coluna "com você" e passam para "com a CCI".
// Pilares: cada serviço tem uma interface PRÓPRIA (não três cards iguais), com
// microanimação em 4 passos sincronizada com a lista de atividades ao lado:
//   01 Fechamento — lista de caixas sendo varrida, detalhe e divergência.
//   02 Conciliação — duas colunas de lançamentos que se reordenam e se encontram.
//   03 LMC — tanque, equação do dia e histórico.
//
// ATENÇÃO (escopo): o texto do LMC fala em APOIO à organização e conferência dos
// registros. Não prometer aqui nada além do que está no contrato.

import { useEffect, useRef, useState } from 'react';
import { LayoutGroup, motion, useInView, useReducedMotion } from 'framer-motion';
import { MENSAGENS } from './config';
import { brl, litros, useContagem } from './util';
import { BotaoWhats, Container, IconeAlerta, IconeCheck, Ilustrativo, PainelUI, Rotulo, Selo } from './primitivos';

const SUAVE = [0.22, 1, 0.36, 1];

// ─── Solução ─────────────────────────────────────────────────────────────
const ROTINAS = ['Fechamento de caixas', 'Conciliação de extratos', 'LMC'];
const FICA_COM_VOCE = ['Administrar o posto', 'Tomar as decisões', 'Acompanhar o que foi conferido'];

const ITEM_QUADRO = 'flex items-center gap-2 rounded-xl px-2.5 py-2.5 text-[12.5px] leading-tight sm:gap-2.5 sm:px-3.5 sm:py-3 sm:text-[13.5px]';

function Chip({ nome, escuro }) {
  return (
    <motion.li
      layoutId={`rotina-${nome}`}
      transition={{ duration: 0.8, ease: SUAVE }}
      className={`${ITEM_QUADRO} font-semibold ${escuro ? 'bg-[#0E766D] text-[#F7F7F7]' : 'border border-dashed border-[#0D1117]/25 bg-[#FFFFFF] text-[#0D1117]'}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${escuro ? 'bg-[#FCB61A]' : 'bg-[#0D1117]/30'}`} aria-hidden="true" />
      {nome}
    </motion.li>
  );
}

// Duas colunas SEMPRE (inclusive no celular): a rotina atravessa de "com você"
// para "com a CCI". O lugar que ela ocupava fica marcado (riscado), então o
// quadro não muda de altura e nada pula embaixo durante a animação.
function QuadroResponsabilidades() {
  const ref = useRef(null);
  const visivel = useInView(ref, { amount: 0.6, once: true });
  const reduzido = !!useReducedMotion();
  const [passou, setPassou] = useState(reduzido);
  useEffect(() => {
    if (!visivel || reduzido) return undefined;
    const t = setTimeout(() => setPassou(true), 700);
    return () => clearTimeout(t);
  }, [visivel, reduzido]);

  return (
    <LayoutGroup>
      <div ref={ref} className="grid grid-cols-2 gap-2 sm:gap-3">
        <div className="rounded-2xl border border-[#0D1117]/10 bg-[#FFFFFF] p-3 sm:rounded-3xl sm:p-5">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#22262B]/50">Com você</p>
          <ul className="mt-3 space-y-1.5 sm:mt-4 sm:space-y-2">
            {FICA_COM_VOCE.map(f => (
              <li key={f} className={`${ITEM_QUADRO} bg-[#F7F7F7] font-medium text-[#0D1117]`}>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#0D1117]/30" aria-hidden="true" />
                {f}
              </li>
            ))}
            {ROTINAS.map(r => (passou
              ? (
                <li key={r} aria-hidden="true" className={`${ITEM_QUADRO} border border-dashed border-[#0D1117]/15 font-medium text-[#22262B]/35 line-through`}>
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#0D1117]/10" />
                  {r}
                </li>
              )
              : <Chip key={r} nome={r} />))}
          </ul>
        </div>
        <div className="flex flex-col rounded-2xl bg-[#0D1117] p-3 sm:rounded-3xl sm:p-5">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#FCB61A]">Com a CCI</p>
          <ul className="mt-3 space-y-1.5 sm:mt-4 sm:space-y-2">
            {passou && ROTINAS.map(r => <Chip key={r} nome={r} escuro />)}
          </ul>
          <motion.p
            initial={false}
            animate={{ opacity: passou ? 1 : 0 }}
            transition={{ duration: 0.6, delay: passou ? 0.7 : 0 }}
            className="mt-auto border-t border-[#F7F7F7]/10 pt-3 text-[12px] leading-snug text-[#F7F7F7]/55 sm:pt-4 sm:text-[13px]"
          >
            Equipe especializada, com processo estruturado e recorrente.
          </motion.p>
        </div>
      </div>
    </LayoutGroup>
  );
}

export function Solucao() {
  return (
    <section id="solucao" className="scroll-mt-16 bg-[#F7F7F7] py-16 sm:py-28">
      <Container className="grid items-center gap-9 sm:gap-12 lg:grid-cols-2 lg:gap-16">
        <div>
          <Rotulo>A solução</Rotulo>
          <h2 className="font-display mt-5 text-[2rem] font-bold leading-[1.08] tracking-[-0.03em] text-[#0D1117] sm:text-[2.6rem] lg:text-[3rem]">
            É exatamente aqui que entra o BPO da CCI.
          </h2>
          <p className="font-display mt-6 text-xl font-semibold leading-snug tracking-[-0.015em] text-[#0E766D] sm:text-[1.45rem]">
            Seu posto não precisa carregar o peso de todo o financeiro.
          </p>
          <p className="mt-5 max-w-xl text-[1.02rem] leading-relaxed text-[#22262B]/75">
            A CCI assume as rotinas operacionais contratadas — fechamento de caixas, conciliação de extratos e LMC — com processos estruturados e profissionais que conhecem a realidade de um posto de combustíveis.
          </p>
          <p className="mt-4 max-w-xl text-[1.02rem] leading-relaxed text-[#22262B]/75">
            Você não precisa montar, treinar e manter sozinho uma equipe interna só para executar essas atividades.
          </p>
          <div className="mt-8">
            <BotaoWhats mensagem={MENSAGENS.solucao} origem="solucao" variante="petroleo" className="w-full sm:w-auto">Quero conhecer a operação</BotaoWhats>
          </div>
        </div>
        <QuadroResponsabilidades />
      </Container>
    </section>
  );
}

// ─── Pilares ─────────────────────────────────────────────────────────────
// Avança 0→3 quando o pilar entra na tela (1x). Movimento reduzido: já no fim.
function usePassos(ref, total = 4, intervalo = 1500) {
  const reduzido = !!useReducedMotion();
  const visivel = useInView(ref, { amount: 0.5, once: true });
  const [passo, setPasso] = useState(() => (reduzido ? total - 1 : -1));
  useEffect(() => {
    if (!visivel || reduzido) return undefined;
    const ts = Array.from({ length: total }, (_, i) => setTimeout(() => setPasso(i), 250 + i * intervalo));
    return () => ts.forEach(clearTimeout);
  }, [visivel, reduzido, total, intervalo]);
  return { passo, reduzido };
}

// 01 — Fechamento de caixas
const FECHAMENTOS = [
  { caixa: 'Caixa 01', turno: 'Turno 1', valor: 6204.1 },
  { caixa: 'Caixa 02', turno: 'Turno 1', valor: 5120 },
  { caixa: 'Caixa 01', turno: 'Turno 2', valor: 7410.6, diverge: true },
  { caixa: 'Caixa 02', turno: 'Turno 2', valor: 4388.9 },
  { caixa: 'Caixa 01', turno: 'Turno 3', valor: 3096.4 },
];

function VisualFechamento({ passo }) {
  return (
    <PainelUI
      titulo="Conferência de fechamentos"
      sub="DIA 14 · 5 FECHAMENTOS"
      status={passo >= 3 ? <Selo tipo="ok">Organizado</Selo> : <Selo>{passo >= 0 ? 'Em conferência' : 'Aguardando'}</Selo>}
    >
      <div className="relative p-2">
        {passo === 0 && <span className="lp-varredura pointer-events-none absolute inset-x-2 top-2 h-9 rounded-lg bg-[#0E766D]/10" aria-hidden="true" />}
        {FECHAMENTOS.map((f, i) => {
          const conferido = passo >= 1 && !f.diverge;
          const alerta = passo >= 2 && f.diverge;
          return (
            <div key={`${f.caixa}${f.turno}`} className={`rounded-lg px-2.5 transition-colors duration-500 ${alerta ? 'bg-[#FCB61A]/20' : ''}`}>
              <div className="flex h-9 items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 text-[12.5px]">
                  <span className="font-semibold text-[#0D1117]">{f.caixa}</span>
                  <span className="font-mono text-[10.5px] uppercase text-[#22262B]/50">{f.turno}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="font-mono text-[12.5px] tabular-nums text-[#0D1117]">{brl(f.valor)}</span>
                  <span className="grid h-4 w-4 place-items-center">
                    {conferido && (
                      <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: i * 0.1, type: 'spring', stiffness: 500, damping: 22 }} className="grid h-4 w-4 place-items-center rounded-full bg-[#0E766D] text-[#F7F7F7]">
                        <IconeCheck className="h-2.5 w-2.5" />
                      </motion.span>
                    )}
                    {alerta && <IconeAlerta className="h-3.5 w-3.5 text-[#0D1117]" />}
                  </span>
                </span>
              </div>
              {/* Detalhe das movimentações do fechamento em análise */}
              {f.diverge && (
                <motion.div
                  initial={false}
                  animate={{ height: passo >= 1 ? 'auto' : 0, opacity: passo >= 1 ? 1 : 0 }}
                  transition={{ duration: 0.5, ease: SUAVE }}
                  className="overflow-hidden"
                >
                  <div className="flex flex-wrap gap-1.5 pb-2.5 pt-0.5">
                    {[['Dinheiro', 1540], ['Cartões', 4210.6], ['PIX', 1660]].map(([nome, v]) => {
                      const ruim = nome === 'PIX' && passo >= 2;
                      return (
                        <span key={nome} className={`rounded-md px-2 py-1 font-mono text-[10.5px] transition-colors duration-500 ${ruim ? 'bg-[#0D1117] text-[#FCB61A]' : 'bg-[#0D1117]/[0.05] text-[#22262B]/75'}`}>
                          {nome} {brl(v)}{ruim && ` · ≠ ${brl(38.5)}`}
                        </span>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between border-t border-[#0D1117]/[0.07] px-4 py-2.5 text-[11.5px] text-[#22262B]/65">
        <span>{passo >= 3 ? '5 fechamentos conferidos' : 'Fechamentos do dia'}</span>
        <span className="font-mono font-semibold text-[#8a6200]">{passo >= 3 ? '1 divergência apontada' : passo >= 2 ? '1 divergência' : ''}</span>
      </div>
    </PainelUI>
  );
}

// 02 — Conciliação de extratos
const REGISTROS = [
  { id: 'a', nome: 'Cartões', dia: '13', valor: 10850.8 },
  { id: 'b', nome: 'PIX', dia: '14', valor: 3381.5 },
  { id: 'c', nome: 'Depósito', dia: '14', valor: 4180 },
  { id: 'd', nome: 'Cartões', dia: '14', valor: 11972.1 },
  { id: 'e', nome: 'Depósito', dia: '15', valor: 2000, semPar: true },
];
const BANCO = {
  a: { nome: 'Crédito cartões', valor: 10850.8 },
  b: { nome: 'PIX recebidos', valor: 3381.5 },
  c: { nome: 'Depósito espécie', valor: 4180 },
  d: { nome: 'Crédito cartões', valor: 11972.1 },
  f: { nome: 'Tarifa bancária', valor: -12.9, semPar: true },
};
const ORDEM_BAGUNCADA = ['c', 'f', 'a', 'd', 'b'];
const ORDEM_ALINHADA = ['a', 'b', 'c', 'd', 'f'];

function ItemLanc({ nome, sub, valor, alerta, direita = false }) {
  return (
    <div className={`flex h-11 flex-col justify-center rounded-lg px-2.5 transition-colors duration-500 ${alerta ? 'bg-[#FCB61A]/25' : 'bg-[#0D1117]/[0.04]'} ${direita ? 'items-end text-right' : ''}`}>
      <span className="max-w-full truncate text-[11.5px] leading-tight text-[#22262B]/75">{nome}{sub && <span className="font-mono text-[10px] text-[#22262B]/45"> · {sub}</span>}</span>
      <span className="font-mono text-[11.5px] font-medium leading-tight tabular-nums text-[#0D1117]">{brl(valor)}</span>
    </div>
  );
}

function VisualConciliacao({ passo }) {
  const ordem = passo >= 1 ? ORDEM_ALINHADA : ORDEM_BAGUNCADA;
  return (
    <PainelUI
      titulo="Conciliação de extratos"
      sub="CONTA MOVIMENTO · DIAS 13 A 15"
      status={passo >= 3 ? <Selo tipo="ok">Organizada</Selo> : <Selo>{passo >= 1 ? 'Comparando' : 'Aguardando'}</Selo>}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)] gap-x-1.5 p-3">
        <p className="pb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#22262B]/50">Registros do posto</p>
        <span />
        <p className="pb-2 text-right font-mono text-[10px] uppercase tracking-[0.12em] text-[#22262B]/50">Extrato bancário</p>

        <motion.div initial={false} animate={{ x: passo >= 1 ? 0 : -8 }} transition={{ duration: 0.7, ease: SUAVE }} className="space-y-1.5">
          {REGISTROS.map(r => <ItemLanc key={r.id} nome={r.nome} sub={`dia ${r.dia}`} valor={r.valor} alerta={r.semPar && passo >= 2} />)}
        </motion.div>

        {/* Onde as duas linhas se encontram */}
        <div className="space-y-1.5" aria-hidden="true">
          {REGISTROS.map((r, i) => (
            <div key={r.id} className="grid h-11 place-items-center">
              {!r.semPar && passo >= 1 && (
                <motion.span initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.4, delay: 0.5 + i * 0.12 }} className="h-[2px] w-full origin-left rounded-full bg-[#0E766D]" />
              )}
              {r.semPar && passo >= 2 && (
                <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="grid h-5 w-5 place-items-center rounded-full bg-[#FCB61A] font-mono text-[11px] font-bold text-[#0D1117]">≠</motion.span>
              )}
            </div>
          ))}
        </div>

        <motion.div initial={false} animate={{ x: passo >= 1 ? 0 : 8, opacity: passo >= 0 ? 1 : 0.3 }} transition={{ duration: 0.7, ease: SUAVE }} className="space-y-1.5">
          {ordem.map(id => (
            <motion.div key={id} layout="position" transition={{ duration: 0.8, ease: SUAVE }}>
              <ItemLanc nome={BANCO[id].nome} valor={BANCO[id].valor} alerta={BANCO[id].semPar && passo >= 2} direita />
            </motion.div>
          ))}
        </motion.div>
      </div>
      <div className="flex items-center justify-between border-t border-[#0D1117]/[0.07] px-4 py-2.5 text-[11.5px] text-[#22262B]/65">
        <span>{passo >= 3 ? '4 movimentações conciliadas' : 'Movimentações do período'}</span>
        <span className="font-mono font-semibold text-[#8a6200]">{passo >= 3 ? '2 pendências listadas' : passo >= 2 ? '2 pendências' : ''}</span>
      </div>
    </PainelUI>
  );
}

// 03 — LMC
const CAPACIDADE = 30000;
const DIAS = ['10', '11', '12', '13', '14', '15', '16'];
const SAIDAS_DIA = [4380, 4710, 5020, 4590, 4812, 5240, 3980];

function VisualLmc({ passo, reduzido }) {
  const conta = passo >= 1;
  const abertura = useContagem(12400, conta, { parado: reduzido });
  const entradas = useContagem(10000, conta, { parado: reduzido });
  const saidas = useContagem(4812, conta, { parado: reduzido });
  const fechamento = useContagem(17588, conta, { parado: reduzido, duracao: 1.5 });
  const nivel = (conta ? 17588 : 12400) / CAPACIDADE;
  const maxSaida = Math.max(...SAIDAS_DIA);

  return (
    <PainelUI
      escuro
      className="!bg-[#1F2B3A]"
      titulo="LMC · Gasolina comum"
      sub="MOVIMENTAÇÃO DIÁRIA"
      status={passo >= 3 ? <Selo tipo="ok" escuro>Registros organizados</Selo> : <Selo escuro>{passo >= 0 ? 'Em conferência' : 'Aguardando'}</Selo>}
    >
      {/* Dias do período sendo registrados */}
      <ol className="flex gap-1.5 px-4 pt-4" aria-label="Dias do período">
        {DIAS.map((d, i) => {
          const feito = passo >= 0;
          return (
            <li key={d} className="flex-1">
              <motion.span
                initial={false}
                animate={{ backgroundColor: feito ? (d === '14' ? '#FCB61A' : '#0E766D') : 'rgba(247,247,247,0.08)', color: feito && d === '14' ? '#0D1117' : '#F7F7F7' }}
                transition={{ duration: 0.35, delay: feito ? i * 0.1 : 0 }}
                className="grid h-8 place-items-center rounded-md font-mono text-[11px]"
              >
                {d}
              </motion.span>
            </li>
          );
        })}
      </ol>

      <div className="grid grid-cols-[64px_minmax(0,1fr)] gap-4 p-4 sm:grid-cols-[84px_minmax(0,1fr)] sm:gap-5">
        {/* Tanque */}
        <div className="relative h-full min-h-[150px] overflow-hidden rounded-[18px] border border-[#F7F7F7]/15 bg-[#0D1117]/40" role="img" aria-label="Nível do tanque (ilustrativo)">
          <motion.div
            initial={false}
            animate={{ height: `${nivel * 100}%` }}
            transition={{ duration: 1.4, ease: SUAVE }}
            className="absolute inset-x-0 bottom-0 bg-[#0E766D]"
          >
            <span className="absolute inset-x-0 top-0 h-px bg-[#FCB61A]" />
          </motion.div>
          {[25, 50, 75].map(m => <span key={m} style={{ bottom: `${m}%` }} className="absolute left-0 h-px w-2.5 bg-[#F7F7F7]/30" aria-hidden="true" />)}
          <span className="absolute inset-x-0 bottom-2 text-center font-mono text-[10px] text-[#F7F7F7]/80">{Math.round(nivel * 100)}%</span>
        </div>

        {/* Equação do dia */}
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F7F7F7]/45">Dia 14</p>
          {[
            ['', 'Estoque de abertura', abertura],
            ['+', 'Entradas (notas fiscais)', entradas],
            ['−', 'Saídas pelos bicos', saidas],
          ].map(([op, nome, v]) => (
            <div key={nome} className="flex items-baseline justify-between gap-2 border-b border-[#F7F7F7]/[0.07] py-1.5">
              <span className="min-w-0 truncate text-[12px] text-[#F7F7F7]/70"><span className="inline-block w-3 font-mono text-[#FCB61A]">{op}</span>{nome}</span>
              <span className="shrink-0 font-mono text-[12px] tabular-nums text-[#F7F7F7]">{litros(v)}</span>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-2 py-2">
            <span className="text-[12px] font-semibold text-[#F7F7F7]"><span className="inline-block w-3 font-mono text-[#FCB61A]">=</span>Estoque de fechamento</span>
            <span className="shrink-0 font-mono text-[14px] font-semibold tabular-nums text-[#FCB61A]">{litros(fechamento)}</span>
          </div>

          {/* Histórico de saídas */}
          <div className="mt-2 flex h-12 items-end gap-1.5" aria-hidden="true">
            {SAIDAS_DIA.map((s, i) => (
              <motion.span
                key={DIAS[i]}
                initial={false}
                animate={{ height: passo >= 2 ? `${(s / maxSaida) * 100}%` : '6%' }}
                transition={{ duration: 0.6, delay: passo >= 2 ? i * 0.06 : 0, ease: SUAVE }}
                className={`flex-1 rounded-t-[3px] ${DIAS[i] === '14' ? 'bg-[#FCB61A]' : 'bg-[#F7F7F7]/25'}`}
              />
            ))}
          </div>
          <p className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#F7F7F7]/40">Saídas por dia · acompanhamento</p>
        </div>
      </div>
    </PainelUI>
  );
}

const PILARES = [
  {
    n: '01',
    nome: 'Fechamento de caixas',
    titulo: 'Cada fechamento do dia passa por conferência.',
    texto: 'Nossa equipe confere os fechamentos diários do posto, verifica as movimentações de cada caixa e organiza o que foi encontrado — inclusive o que não bateu.',
    acoes: ['Conferência dos fechamentos', 'Verificação de movimentações', 'Identificação de divergências', 'Organização das informações'],
    Visual: VisualFechamento,
  },
  {
    n: '02',
    nome: 'Conciliação de extratos',
    titulo: 'O que o posto registrou, comparado com o que o banco mostra.',
    texto: 'Comparamos as movimentações financeiras com os registros correspondentes, buscando identificar e organizar as divergências e pendências para que nada fique sem explicação.',
    acoes: ['Conferência de extratos', 'Comparação das movimentações', 'Identificação de pendências', 'Organização das conciliações'],
    Visual: VisualConciliacao,
  },
  {
    n: '03',
    nome: 'LMC',
    titulo: 'Os registros do Livro de Movimentação de Combustíveis, organizados e conferidos.',
    texto: 'Damos suporte à organização e à conferência dos registros relacionados ao LMC, acompanhando as informações de entradas, saídas e estoques de cada combustível.',
    acoes: ['Organização dos registros', 'Conferência das movimentações', 'Acompanhamento das informações', 'Apoio à consistência dos registros do LMC'],
    nota: 'O que entra no escopo do LMC é definido no diagnóstico, conforme a operação de cada posto.',
    Visual: VisualLmc,
  },
];

function Pilar({ p, invertido }) {
  // Observa a INTERFACE (não o bloco todo): os passos só andam com ela na tela.
  const ref = useRef(null);
  const { passo, reduzido } = usePassos(ref);
  const colTexto = invertido ? 'lg:col-start-2' : 'lg:col-start-1';
  const colVisual = invertido ? 'lg:col-start-1' : 'lg:col-start-2';
  return (
    <article className="grid gap-x-16 gap-y-7 border-t border-[#0D1117]/10 py-11 first:border-t-0 sm:py-20 lg:grid-cols-2 lg:gap-y-0">
      <div className={`lg:row-start-1 lg:self-end ${colTexto}`}>
        <div className="flex items-center gap-4">
          <span className="font-display text-[3rem] font-bold leading-none tracking-[-0.05em] text-[#0E766D] sm:text-[4.5rem]">{p.n}</span>
          <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#22262B]/60">{p.nome}</span>
        </div>
        <h3 className="font-display mt-4 text-[1.45rem] font-semibold leading-[1.15] tracking-[-0.02em] text-[#0D1117] sm:mt-5 sm:text-[2rem]">{p.titulo}</h3>
        <p className="mt-3 max-w-xl text-[1rem] leading-relaxed text-[#22262B]/75 sm:mt-4">{p.texto}</p>
      </div>

      <div ref={ref} className={`lg:row-span-2 lg:row-start-1 lg:self-center ${colVisual}`}>
        <div className="mx-auto w-full max-w-[520px]">
          {/* Celular: a atividade em andamento aparece colada na interface (a lista completa vem depois) */}
          <div className="mb-3 lg:hidden" aria-hidden="true">
            <div className="flex gap-1">
              {p.acoes.map((a, i) => <span key={a} className={`h-1 flex-1 rounded-full transition-colors duration-500 ${passo >= i ? 'bg-[#0E766D]' : 'bg-[#0D1117]/10'}`} />)}
            </div>
            <p className="mt-2 flex min-h-5 items-center gap-2 text-[13px] font-semibold text-[#0D1117]">
              <span className="font-mono text-[10.5px] font-normal text-[#0E766D]">{Math.max(passo, 0) + 1}/{p.acoes.length}</span>
              {p.acoes[Math.max(passo, 0)]}
            </p>
          </div>
          <p.Visual passo={passo} reduzido={reduzido} />
          <div className="mt-3 text-right"><Ilustrativo /></div>
        </div>
      </div>

      <div className={`lg:row-start-2 lg:self-start lg:pt-7 ${colTexto}`}>
        {/* Celular: grade 2×2 compacta; desktop: lista que acompanha a animação */}
        <ul className="grid grid-cols-2 gap-x-3 gap-y-3 lg:block lg:space-y-1">
          {p.acoes.map((a, i) => {
            const feito = passo >= i;
            const atual = passo === i;
            return (
              <li key={a} className={`flex items-start gap-2 transition-colors duration-500 lg:items-center lg:gap-3 lg:rounded-xl lg:px-3 lg:py-2.5 ${atual ? 'lg:bg-[#0D1117]/[0.05]' : ''}`}>
                <span className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full transition-colors duration-500 lg:h-5 lg:w-5 ${feito ? 'bg-[#0E766D] text-[#F7F7F7]' : 'border border-[#0D1117]/20 text-transparent'}`}>
                  <IconeCheck className="h-3 w-3" />
                </span>
                <span className={`pt-px text-[13px] leading-tight transition-colors duration-500 lg:pt-0 lg:text-[0.98rem] ${feito ? 'font-medium text-[#0D1117]' : 'text-[#22262B]/55'}`}>{a}</span>
              </li>
            );
          })}
        </ul>
        {p.nota && <p className="mt-5 max-w-xl border-l-2 border-[#FCB61A] pl-4 text-[0.88rem] leading-relaxed text-[#22262B]/65">{p.nota}</p>}
      </div>
    </article>
  );
}

export function Pilares() {
  return (
    <section id="servicos" className="scroll-mt-16 bg-[#FFFFFF] pt-16 sm:pt-28">
      <Container>
        <div className="max-w-3xl">
          <Rotulo>O que a CCI faz</Rotulo>
          <h2 className="font-display mt-5 text-[2rem] font-bold leading-[1.08] tracking-[-0.03em] text-[#0D1117] sm:text-[2.6rem] lg:text-[3rem]">
            Três rotinas. Cada uma com o seu processo.
          </h2>
        </div>
        <div className="mt-2 sm:mt-6">
          {PILARES.map((p, i) => <Pilar key={p.n} p={p} invertido={i % 2 === 1} />)}
        </div>
      </Container>

      {/* CTA depois dos serviços */}
      <div className="bg-[#0E766D]">
        <Container className="flex flex-col items-start justify-between gap-6 py-10 sm:py-12 lg:flex-row lg:items-center">
          <p className="font-display max-w-2xl text-[1.45rem] font-semibold leading-snug tracking-[-0.02em] text-[#F7F7F7] sm:text-[1.8rem]">
            Quer ver como essas três rotinas ficariam no seu posto?
          </p>
          <BotaoWhats mensagem={MENSAGENS.servicos} origem="servicos" tamanho="lg" className="w-full shrink-0 sm:w-auto">Quero terceirizar essas rotinas</BotaoWhats>
        </Container>
      </div>
    </section>
  );
}
