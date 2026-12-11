// Visões das tarefas: Lista | Kanban | Agenda (a escolhida fica salva no
// navegador). Usado pela CCI (gestor) e pelo funcionário.
// Celular (<768px): Kanban vira "Quadro" (uma coluna por vez, escolhida em
// chips com contador — arrastar não funciona no toque) e a Agenda vira uma
// faixa de dias + lista do dia escolhido (7 colunas não cabem na tela).

import { useEffect, useMemo, useRef, useState } from 'react';
import { useEhCelular } from '../../hooks/useEhCelular';
import { List, Columns3, CalendarDays, ChevronLeft, ChevronRight, Clock, Play, Loader2, ChevronRight as Seta } from 'lucide-react';
import ListaTarefas from './ListaTarefas';
import { ReferenciaBadge } from './CamposTarefas';
import * as tarefasService from '../../services/tarefasService';
import { STATUS_TAREFA, statusEfetivo, rotinaNoDia, fmtDataHora } from '../../utils/tarefas';

const VISOES = [
  { k: 'lista', rot: 'Lista', icon: List },
  { k: 'kanban', rot: 'Kanban', icon: Columns3 },
  { k: 'agenda', rot: 'Agenda', icon: CalendarDays },
];
// Padrão: Kanban. A escolha do usuário fica salva (chave v2 = todos recomeçam no Kanban).
const lerVisao = () => { try { return localStorage.getItem('tarefas_visao_v2') || 'kanban'; } catch { return 'kanban'; } };

export default function VisoesTarefas({ tarefas, rotinas = [], gestor = false, onAbrir, onAlterado, onErro, abaInicial, vazio, visaoInicial }) {
  const [visao, setVisao] = useState(() => visaoInicial || lerVisao());
  const trocar = (v) => { setVisao(v); try { localStorage.setItem('tarefas_visao_v2', v); } catch { /* sem storage */ } };
  const celular = useEhCelular();

  return (
    <div>
      <div role="tablist" aria-label="Visualização" className="mb-3 flex sm:inline-flex rounded-lg bg-gray-100 p-1">
        {VISOES.map(v => (
          <button key={v.k} role="tab" aria-selected={visao === v.k} onClick={() => trocar(v.k)}
            className={`flex flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-md px-3 h-10 sm:h-auto sm:py-1.5 text-sm sm:text-xs font-medium ${visao === v.k ? 'bg-white text-gray-900 shadow-sm font-semibold' : 'text-gray-600 hover:text-gray-800'}`}>
            <v.icon className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" /> {celular && v.k === 'kanban' ? 'Quadro' : v.rot}
          </button>
        ))}
      </div>
      {visao === 'kanban' ? (
        celular
          ? <QuadroCelular tarefas={tarefas} gestor={gestor} onAbrir={onAbrir} onAlterado={onAlterado} onErro={onErro} vazio={vazio} />
          : <Kanban tarefas={tarefas} gestor={gestor} onAbrir={onAbrir} onAlterado={onAlterado} onErro={onErro} />
      ) : visao === 'agenda' ? (
        celular
          ? <AgendaCelular tarefas={tarefas} rotinas={gestor ? rotinas : []} gestor={gestor} onAbrir={onAbrir} />
          : <Agenda tarefas={tarefas} rotinas={gestor ? rotinas : []} onAbrir={onAbrir} />
      ) : (
        <ListaTarefas tarefas={tarefas} gestor={gestor} onAbrir={onAbrir} abaInicial={abaInicial} vazio={vazio} />
      )}
    </div>
  );
}

// ─── Kanban ─────────────────────────────────────────────────────
// Arrastar só faz as transições permitidas; o banco valida (checklist,
// evidência). Aprovar arrastando para Concluída = validação da CCI.
// Devolver/cancelar/reabrir: pelo detalhe (pedem motivo/confirmação).
const COLUNAS = [
  { k: 'a_fazer', rot: 'A fazer' },
  { k: 'em_andamento', rot: 'Em andamento' },
  { k: 'atrasada', rot: 'Atrasada' },
  { k: 'aguardando_validacao', rot: 'Aguardando validação' },
  { k: 'concluida', rot: 'Concluída' },
];

// Altura do quadro = do topo dele até o fim da janela (as colunas rolam por dentro).
function useAlturaAteFim(margem = 24) {
  const ref = useRef(null);
  const [altura, setAltura] = useState(null);
  useEffect(() => {
    let raf = 0;
    const medir = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!ref.current) return;
        const topo = ref.current.getBoundingClientRect().top + window.scrollY;
        setAltura(Math.max(320, window.innerHeight - topo - margem));
      });
    };
    medir();
    window.addEventListener('resize', medir);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', medir); };
  }, [margem]);
  return [ref, altura];
}

// Borda suave de cada coluna, na cor do status (claro e escuro — ver index.css).
const BORDA_STATUS = {
  a_fazer: 'border-gray-200', em_andamento: 'border-blue-200', atrasada: 'border-rose-200',
  aguardando_validacao: 'border-purple-200', concluida: 'border-emerald-200',
};

function Kanban({ tarefas, gestor, onAbrir, onAlterado, onErro }) {
  const [arrastando, setArrastando] = useState(null);
  const [quadroRef, altura] = useAlturaAteFim();
  const porColuna = useMemo(() => {
    const m = Object.fromEntries(COLUNAS.map(c => [c.k, []]));
    tarefas.forEach(t => { const st = statusEfetivo(t); if (m[st]) m[st].push(t); });
    Object.values(m).forEach(l => l.sort((a, b) => new Date(a.vence_em) - new Date(b.vence_em)));
    m.concluida = m.concluida.slice(-50).reverse();
    return m;
  }, [tarefas]);

  const soltar = async (destino) => {
    const t = arrastando;
    setArrastando(null);
    if (!t || statusEfetivo(t) === destino) return;
    try {
      if (destino === 'em_andamento' && t.status === 'a_fazer') await tarefasService.alterarStatus(t.id, 'em_andamento');
      else if (destino === 'aguardando_validacao' && ['a_fazer', 'em_andamento'].includes(t.status)) await tarefasService.alterarStatus(t.id, 'aguardando_validacao');
      else if (destino === 'concluida' && gestor && t.status === 'aguardando_validacao') await tarefasService.validarTarefa(t.id, true);
      else { onAbrir(t); return; } // demais mudanças pelo detalhe
      onAlterado?.();
    } catch (e) { onErro?.(e.message); }
  };

  return (
    <div ref={quadroRef} className="flex gap-3 overflow-x-auto pb-2" style={altura ? { height: altura } : undefined}>
      {COLUNAS.map(c => (
        <div key={c.k} onDragOver={e => e.preventDefault()} onDrop={() => soltar(c.k)}
          className={`flex min-h-0 min-w-[15rem] flex-1 flex-col rounded-xl border bg-gray-50 p-2 ${BORDA_STATUS[c.k]} ${arrastando ? 'ring-1 ring-dashed ring-gray-300' : ''}`}>
          <div className="mb-2 flex items-center justify-between px-1">
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TAREFA[c.k].cls}`}>{c.rot}</span>
            <span className="text-xs tabular-nums text-gray-400">{porColuna[c.k].length}</span>
          </div>
          <div className="min-h-[4rem] flex-1 space-y-2 overflow-y-auto pr-0.5">
            {porColuna[c.k].map(t => (
              <div key={t.id} draggable onDragStart={() => setArrastando(t)} onDragEnd={() => setArrastando(null)}
                onClick={() => onAbrir(t)}
                className="cursor-pointer rounded-lg border border-gray-200 bg-white p-2.5 shadow-sm hover:border-gray-300">
                <p className="text-[13px] font-medium text-gray-900 leading-snug">{t.titulo}</p>
                <ReferenciaBadge t={t} />
                <p className="mt-0.5 truncate text-[11px] text-gray-500">
                  {gestor ? `${t.cliente?.razao_social || t.cliente?.nome || ''} · ${t.responsavel?.nome || 'Sem responsável'}` : (t.setor?.nome || 'Sem setor')}
                </p>
                <p className={`mt-1 flex items-center gap-1 text-[11px] ${c.k === 'atrasada' ? 'font-medium text-rose-600' : 'text-gray-400'}`}>
                  <Clock className="h-3 w-3" /> {fmtDataHora(t.vence_em)}
                </p>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Agenda (semana / mês) — visual no estilo Google Agenda ─────
// Tarefas pelo vencimento (dia E hora); para a CCI, também as ocorrências
// PREVISTAS das rotinas ativas em dias futuros (ainda não geradas), no horário
// da rotina. Semana: grade de horas com cada tarefa posicionada no horário,
// linha vermelha na hora atual. Mês: grade de dias com chips "hh:mm título".
// A semana começa no domingo (como o Google). O celular usa a AgendaCelular.
const DIAS_SEM = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const chaveDia = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
function inicioSemana(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function inicioSemanaDom(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - x.getDay()); return x; }

// Cor do ponto de status (Agenda do celular e chips do mês).
const PONTO_STATUS = {
  a_fazer: 'bg-slate-400', em_andamento: 'bg-blue-500', atrasada: 'bg-rose-500',
  aguardando_validacao: 'bg-violet-500', concluida: 'bg-emerald-500', cancelada: 'bg-gray-300',
};
// Bloco do evento na grade da semana: fundo suave + faixa à esquerda na cor do status.
const BLOCO_STATUS = {
  a_fazer: 'bg-slate-100 border-slate-400 text-slate-800',
  em_andamento: 'bg-blue-50 border-blue-500 text-blue-900',
  atrasada: 'bg-rose-50 border-rose-500 text-rose-900',
  aguardando_validacao: 'bg-violet-50 border-violet-500 text-violet-900',
  concluida: 'bg-emerald-50 border-emerald-500 text-emerald-900',
  cancelada: 'bg-gray-50 border-gray-300 text-gray-500 line-through',
};

const HORA_PX = 48;      // altura de 1h na grade
const DURACAO_MIN = 50;  // tarefa é um prazo (um instante): o bloco ocupa ~50min a partir dele
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const minutosDoDia = (d) => d.getHours() * 60 + d.getMinutes();
const minutosRotina = (r) => { const [h, m] = String(r.horario || '18:00').split(':').map(Number); return (h || 0) * 60 + (m || 0); };

// Lado a lado quando se sobrepõem (como o Google): agrupa em blocos contínuos e
// dá a cada evento a 1ª "faixa" livre; largura = 1/faixas do bloco.
function distribuirFaixas(eventos) {
  const ord = [...eventos].sort((a, b) => a.ini - b.ini);
  const saida = [];
  let grupo = []; let fimGrupo = -1;
  const fechar = () => {
    const fins = [];
    grupo.forEach(e => {
      let f = fins.findIndex(x => x <= e.ini);
      if (f === -1) { f = fins.length; fins.push(0); }
      fins[f] = e.ini + DURACAO_MIN;
      e.faixa = f;
    });
    grupo.forEach(e => saida.push({ ...e, faixas: fins.length }));
    grupo = [];
  };
  ord.forEach(e => {
    if (grupo.length && e.ini >= fimGrupo) fechar();
    grupo.push(e);
    fimGrupo = Math.max(fimGrupo, e.ini + DURACAO_MIN);
  });
  if (grupo.length) fechar();
  return saida;
}

function Agenda({ tarefas, rotinas, onAbrir }) {
  const [modo, setModo] = useState('semana');
  const [ref, setRef] = useState(() => new Date());
  const [quadroRef, altura] = useAlturaAteFim();
  const corpoRef = useRef(null);
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => { const id = setInterval(() => setAgora(new Date()), 60000); return () => clearInterval(id); }, []);

  const dias = useMemo(() => {
    if (modo === 'semana') {
      const ini = inicioSemanaDom(ref);
      return Array.from({ length: 7 }, (_, i) => { const d = new Date(ini); d.setDate(d.getDate() + i); return d; });
    }
    const primeiro = new Date(ref.getFullYear(), ref.getMonth(), 1);
    const ini = inicioSemanaDom(primeiro);
    const ultimo = new Date(ref.getFullYear(), ref.getMonth() + 1, 0);
    const total = Math.ceil(((ultimo - ini) / 86400000 + 1) / 7) * 7;
    return Array.from({ length: total }, (_, i) => { const d = new Date(ini); d.setDate(d.getDate() + i); return d; });
  }, [modo, ref]);

  const porDia = useMemo(() => {
    const m = new Map();
    tarefas.forEach(t => { const k = chaveDia(new Date(t.vence_em)); if (!m.has(k)) m.set(k, []); m.get(k).push(t); });
    return m;
  }, [tarefas]);

  const hoje = new Date(agora); hoje.setHours(0, 0, 0, 0);
  // Previstas: rotinas ativas em dias FUTUROS sem tarefa gerada ainda.
  const previstas = (d) => (d > hoje
    ? rotinas.filter(r => rotinaNoDia(r, d) && !(porDia.get(chaveDia(d)) || []).some(t => t.rotina_id === r.id))
    : []);

  // Eventos de um dia: tarefas (no horário do vencimento) + previstas (horário da rotina).
  const eventosDoDia = (d) => [
    ...(porDia.get(chaveDia(d)) || []).map(t => ({ id: t.id, tipo: 'tarefa', t, titulo: t.titulo, ini: minutosDoDia(new Date(t.vence_em)) })),
    ...previstas(d).map(r => ({ id: `r-${r.id}`, tipo: 'prevista', r, titulo: r.nome, ini: minutosRotina(r) })),
  ];

  const andar = (n) => setRef(r => {
    const x = new Date(r);
    if (modo === 'semana') x.setDate(x.getDate() + 7 * n); else x.setMonth(x.getMonth() + n);
    return x;
  });
  const mesAno = (d, o = {}) => d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', ...o });
  const titulo = (() => {
    if (modo === 'mes') return mesAno(ref);
    const a = dias[0]; const b = dias[6];
    if (a.getMonth() === b.getMonth()) return mesAno(a);
    const curto = (d) => d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
    return a.getFullYear() === b.getFullYear() ? `${curto(a)} – ${curto(b)} de ${b.getFullYear()}` : `${curto(a)} de ${a.getFullYear()} – ${curto(b)} de ${b.getFullYear()}`;
  })();

  // Semana: abre 1h antes do 1º evento da semana (sem eventos: 7h), como o Google.
  const primeiraHora = useMemo(() => {
    if (modo !== 'semana') return 0;
    const inis = dias.flatMap(d => eventosDoDia(d).map(e => e.ini));
    return inis.length ? Math.max(0, Math.min(...inis) - 60) : 7 * 60;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modo, dias, porDia, rotinas]);
  useEffect(() => {
    if (corpoRef.current) corpoRef.current.scrollTop = (primeiraHora / 60) * HORA_PX;
  }, [primeiraHora]);

  const cabecalhoDia = (d, grande) => {
    const ehHoje = d.getTime() === hoje.getTime();
    const sem = d.toLocaleDateString('pt-BR', { weekday: 'short' }).toUpperCase();
    return (
      <div className="flex flex-col items-center gap-1 py-2">
        <span className={`text-[10.5px] font-semibold tracking-wider ${ehHoje ? 'text-teal-700' : 'text-gray-500'}`}>{sem}</span>
        {grande && (
          <span className={`flex h-10 w-10 items-center justify-center rounded-full text-[22px] leading-none ${ehHoje ? 'bg-teal-600 font-semibold text-white' : 'text-gray-800'}`}>
            {d.getDate()}
          </span>
        )}
      </div>
    );
  };

  return (
    <div ref={quadroRef} className="flex flex-col overflow-hidden rounded-xl border border-gray-200/70 bg-white shadow-sm"
      style={altura ? { height: altura } : undefined}>
      {/* Barra: Hoje · ‹ › · Mês/ano | Semana/Mês */}
      <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <button onClick={() => setRef(new Date())}
            className="h-8 rounded-full border border-gray-300 px-4 text-[13px] font-medium text-gray-700 hover:bg-gray-50">Hoje</button>
          <div className="flex items-center">
            <button onClick={() => andar(-1)} aria-label={modo === 'semana' ? 'Semana anterior' : 'Mês anterior'}
              className="flex h-8 w-8 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100"><ChevronLeft className="h-4 w-4" /></button>
            <button onClick={() => andar(1)} aria-label={modo === 'semana' ? 'Próxima semana' : 'Próximo mês'}
              className="flex h-8 w-8 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100"><ChevronRight className="h-4 w-4" /></button>
          </div>
          <h3 className="text-lg font-normal text-gray-800">{titulo.charAt(0).toUpperCase() + titulo.slice(1)}</h3>
        </div>
        <div className="inline-flex rounded-full border border-gray-300 p-0.5">
          {['semana', 'mes'].map(m => (
            <button key={m} onClick={() => setModo(m)} aria-pressed={modo === m}
              className={`rounded-full px-3.5 py-1 text-[13px] font-medium ${modo === m ? 'bg-teal-50 text-teal-800' : 'text-gray-600 hover:bg-gray-50'}`}>
              {m === 'semana' ? 'Semana' : 'Mês'}
            </button>
          ))}
        </div>
      </div>

      {modo === 'semana' ? (
        <>
          {/* Cabeçalho dos dias (DOM. / número grande; hoje no círculo) */}
          <div className="grid flex-shrink-0 grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b border-gray-200">
            <div className="flex items-end justify-end pb-1 pr-2 text-[10px] font-medium text-gray-400">BRT</div>
            {dias.map(d => <div key={d.toISOString()} className="border-l border-gray-100">{cabecalhoDia(d, true)}</div>)}
          </div>
          {/* Grade de horas (rola por dentro) */}
          <div ref={corpoRef} className="min-h-0 flex-1 overflow-y-auto">
            <div className="relative grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]" style={{ height: 24 * HORA_PX }}>
              {/* Rótulos das horas */}
              <div className="relative">
                {Array.from({ length: 23 }, (_, i) => i + 1).map(h => (
                  <span key={h} className="absolute right-2 -translate-y-1/2 text-[10.5px] text-gray-400" style={{ top: h * HORA_PX }}>
                    {String(h).padStart(2, '0')}:00
                  </span>
                ))}
              </div>
              {dias.map(d => {
                const ehHoje = d.getTime() === hoje.getTime();
                const eventos = distribuirFaixas(eventosDoDia(d));
                return (
                  <div key={d.toISOString()} className="relative border-l border-gray-100">
                    {/* Linhas das horas */}
                    {Array.from({ length: 24 }, (_, h) => (
                      <div key={h} className="absolute inset-x-0 border-t border-gray-100" style={{ top: h * HORA_PX }} aria-hidden="true" />
                    ))}
                    {eventos.map(e => {
                      const top = (e.ini / 60) * HORA_PX;
                      const alt = Math.max(22, (DURACAO_MIN / 60) * HORA_PX - 2);
                      const larg = 100 / e.faixas;
                      const pos = { top, height: alt, left: `calc(${e.faixa * larg}% + 2px)`, width: `calc(${larg}% - 4px)` };
                      if (e.tipo === 'prevista') {
                        return (
                          <div key={e.id} title={`Prevista — rotina ${e.titulo} · ${hhmm(e.ini)}`} style={pos}
                            className="absolute overflow-hidden rounded-md border border-dashed border-gray-300 bg-white/70 px-1.5 py-0.5 text-[11px] leading-tight text-gray-400">
                            <p className="truncate font-medium">{e.titulo}</p>
                            <p className="truncate">{hhmm(e.ini)}</p>
                          </div>
                        );
                      }
                      const st = statusEfetivo(e.t);
                      return (
                        <button key={e.id} onClick={() => onAbrir(e.t)} style={pos}
                          title={`${e.titulo} — ${STATUS_TAREFA[st].rotulo} · ${hhmm(e.ini)}`}
                          className={`absolute overflow-hidden rounded-md border-l-[3px] px-1.5 py-0.5 text-left text-[11px] leading-tight shadow-sm transition hover:z-10 hover:shadow-md ${BLOCO_STATUS[st] || BLOCO_STATUS.a_fazer}`}>
                          <p className="truncate font-semibold">{e.titulo}</p>
                          <p className="truncate opacity-75">{hhmm(e.ini)}</p>
                        </button>
                      );
                    })}
                    {/* Agora: linha vermelha com o ponto (só no dia de hoje) */}
                    {ehHoje && (
                      <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top: (minutosDoDia(agora) / 60) * HORA_PX }} aria-hidden="true">
                        <div className="absolute -left-1.5 -top-1.5 h-3 w-3 rounded-full bg-rose-500" />
                        <div className="border-t-2 border-rose-500" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="grid flex-shrink-0 grid-cols-7 border-b border-gray-200">
            {dias.slice(0, 7).map(d => <div key={d.toISOString()} className="border-l border-gray-100 first:border-l-0">{cabecalhoDia(d, false)}</div>)}
          </div>
          {/* Linhas dividem a altura disponível; cada dia rola por dentro. */}
          <div className="grid min-h-0 flex-1 grid-cols-7 auto-rows-fr overflow-y-auto">
            {dias.map(d => {
              const eventos = eventosDoDia(d).sort((a, b) => a.ini - b.ini);
              const foraMes = d.getMonth() !== ref.getMonth();
              const ehHoje = d.getTime() === hoje.getTime();
              const limite = 4;
              return (
                <div key={d.toISOString()} className="min-h-[6rem] overflow-hidden border-b border-l border-gray-100 px-1 pb-1 [&:nth-child(7n+1)]:border-l-0">
                  <div className="flex justify-center pt-1">
                    <span className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12px] ${ehHoje ? 'bg-teal-600 font-semibold text-white' : foraMes ? 'text-gray-300' : 'font-medium text-gray-700'}`}>
                      {d.getDate() === 1 ? `${d.getDate()} ${d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}` : d.getDate()}
                    </span>
                  </div>
                  <div className="mt-0.5 space-y-px">
                    {eventos.slice(0, limite).map(e => {
                      if (e.tipo === 'prevista') {
                        return (
                          <p key={e.id} title={`Prevista — rotina ${e.titulo}`}
                            className="flex items-center gap-1 truncate rounded border border-dashed border-gray-300 px-1.5 py-px text-[11px] text-gray-400">
                            <span className="tabular-nums">{hhmm(e.ini)}</span> <span className="truncate">{e.titulo}</span>
                          </p>
                        );
                      }
                      const st = statusEfetivo(e.t);
                      return (
                        <button key={e.id} onClick={() => onAbrir(e.t)} title={`${e.titulo} — ${STATUS_TAREFA[st].rotulo}`}
                          className="flex w-full items-center gap-1.5 rounded px-1.5 py-px text-left text-[11px] text-gray-700 hover:bg-gray-100">
                          <span className={`h-2 w-2 flex-shrink-0 rounded-full ${PONTO_STATUS[st] || 'bg-gray-400'}`} aria-hidden="true" />
                          <span className="tabular-nums text-gray-500">{hhmm(e.ini)}</span>
                          <span className="min-w-0 truncate font-medium">{e.titulo}</span>
                        </button>
                      );
                    })}
                    {eventos.length > limite && (
                      <button onClick={() => { setModo('semana'); setRef(new Date(d)); }}
                        className="w-full rounded px-1.5 py-px text-left text-[11px] font-medium text-gray-500 hover:bg-gray-100">
                        Mais {eventos.length - limite}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {rotinas.length > 0 && (
        <p className="flex-shrink-0 border-t border-gray-100 px-3 py-1.5 text-[11px] text-gray-400">Contorno tracejado = ocorrência prevista de rotina (a tarefa é gerada no próprio dia).</p>
      )}
    </div>
  );
}

// ─── Celular ────────────────────────────────────────────────────

// Cartão de tarefa grande (toque em qualquer lugar abre o detalhe).
// `acao` opcional: botão rápido no rodapé (ex.: Iniciar).
function CartaoTarefaCelular({ t, gestor, onAbrir, acao }) {
  const st = statusEfetivo(t);
  const ck = t.checklist || [];
  return (
    <li className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <button type="button" onClick={() => onAbrir(t)} className="flex w-full items-start gap-3 p-4 text-left active:bg-gray-50 rounded-xl">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-snug text-gray-900">{t.titulo}</p>
          <ReferenciaBadge t={t} />
          <p className="mt-1 truncate text-[13px] text-gray-600">
            {gestor ? `${t.cliente?.razao_social || t.cliente?.nome || ''} · ${t.responsavel?.nome || 'Sem responsável'}` : (t.setor?.nome || 'Sem setor')}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
            <span className={`inline-flex items-center gap-1 ${st === 'atrasada' ? 'font-semibold text-rose-700' : 'text-gray-700'}`}>
              <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {fmtDataHora(t.vence_em)}
            </span>
            {ck.length > 0 && <span className="text-gray-600 tabular-nums">Checklist {ck.filter(i => i.feito).length}/{ck.length}</span>}
          </div>
        </div>
        <Seta className="mt-1 h-5 w-5 flex-shrink-0 text-gray-400" aria-hidden="true" />
      </button>
      {acao}
    </li>
  );
}

// Kanban no celular: chips de status (com contador) + lista da coluna escolhida.
// Começa na coluna mais urgente que tiver tarefa. "Iniciar" substitui o
// arrastar de A fazer → Em andamento; as demais mudanças seguem pelo detalhe.
function QuadroCelular({ tarefas, gestor, onAbrir, onAlterado, onErro, vazio }) {
  const porColuna = useMemo(() => {
    const m = Object.fromEntries(COLUNAS.map(c => [c.k, []]));
    tarefas.forEach(t => { const st = statusEfetivo(t); if (m[st]) m[st].push(t); });
    Object.values(m).forEach(l => l.sort((a, b) => new Date(a.vence_em) - new Date(b.vence_em)));
    m.concluida = m.concluida.slice(-50).reverse();
    return m;
  }, [tarefas]);
  const [coluna, setColuna] = useState(() => {
    const ordem = ['atrasada', 'a_fazer', 'em_andamento', 'aguardando_validacao', 'concluida'];
    return ordem.find(k => porColuna[k].length > 0) || 'a_fazer';
  });
  const [iniciando, setIniciando] = useState(null);

  const iniciar = async (t) => {
    setIniciando(t.id);
    try { await tarefasService.alterarStatus(t.id, 'em_andamento'); onAlterado?.(); }
    catch (e) { onErro?.(e.message); }
    finally { setIniciando(null); }
  };

  const lista = porColuna[coluna] || [];
  return (
    <div>
      <div role="tablist" aria-label="Situação" className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 snap-x snap-mandatory scroll-px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {COLUNAS.map(c => {
          const on = c.k === coluna;
          const n = porColuna[c.k].length;
          return (
            <button key={c.k} role="tab" aria-selected={on} onClick={() => setColuna(c.k)}
              className={`snap-start flex h-10 flex-shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap ${
                on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700'}`}>
              {c.rot}
              <span className={`inline-flex min-w-[22px] h-[22px] items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums ${
                on ? 'bg-white/20 text-white' : c.k === 'atrasada' && n ? 'bg-rose-100 text-rose-800' : 'bg-gray-100 text-gray-700'}`}>{n}</span>
            </button>
          );
        })}
      </div>
      {lista.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
          <p className="text-sm font-medium text-gray-800">Nenhuma tarefa em “{COLUNAS.find(c => c.k === coluna)?.rot}”.</p>
          {tarefas.length === 0 && vazio && <p className="mt-1 text-[13px] text-gray-600">{vazio}</p>}
        </div>
      ) : (
        <ul className="space-y-2">
          {lista.map(t => (
            <CartaoTarefaCelular key={t.id} t={t} gestor={gestor} onAbrir={onAbrir}
              acao={t.status === 'a_fazer' && (
                <div className="border-t border-gray-100 px-4 py-2">
                  <button type="button" onClick={() => iniciar(t)} disabled={iniciando === t.id}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2 -ml-2 text-sm font-semibold text-blue-700 active:bg-blue-50 disabled:opacity-60">
                    {iniciando === t.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                    Iniciar tarefa
                  </button>
                </div>
              )} />
          ))}
        </ul>
      )}
    </div>
  );
}

// Agenda no celular: navegação por semana, faixa com os 7 dias (pontinhos =
// tem tarefa) e a lista do dia escolhido logo abaixo.
function AgendaCelular({ tarefas, rotinas, gestor, onAbrir }) {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const [dia, setDia] = useState(() => new Date(hoje));
  const ini = inicioSemana(dia);
  const dias = Array.from({ length: 7 }, (_, i) => { const d = new Date(ini); d.setDate(d.getDate() + i); return d; });

  const porDia = useMemo(() => {
    const m = new Map();
    tarefas.forEach(t => { const k = chaveDia(new Date(t.vence_em)); if (!m.has(k)) m.set(k, []); m.get(k).push(t); });
    m.forEach(l => l.sort((a, b) => new Date(a.vence_em) - new Date(b.vence_em)));
    return m;
  }, [tarefas]);

  const andar = (n) => setDia(d => { const x = new Date(d); x.setDate(x.getDate() + 7 * n); return x; });
  const lista = porDia.get(chaveDia(dia)) || [];
  const previstas = dia > hoje
    ? rotinas.filter(r => rotinaNoDia(r, dia) && !lista.some(t => t.rotina_id === r.id))
    : [];
  const mesAno = dia.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const ehHoje = dia.getTime() === hoje.getTime();

  return (
    <div>
      <div className="rounded-xl border border-gray-200/70 bg-white shadow-sm">
        <div className="flex items-center justify-between px-1 py-1">
          <button onClick={() => andar(-1)} aria-label="Semana anterior" className="flex h-11 w-11 items-center justify-center rounded-lg text-gray-600 active:bg-gray-100"><ChevronLeft className="h-5 w-5" /></button>
          <div className="text-center">
            <p className="text-sm font-semibold capitalize text-gray-900" aria-live="polite">{mesAno}</p>
            {!ehHoje && <button onClick={() => setDia(new Date(hoje))} className="text-xs font-semibold text-blue-700">Voltar para hoje</button>}
          </div>
          <button onClick={() => andar(1)} aria-label="Próxima semana" className="flex h-11 w-11 items-center justify-center rounded-lg text-gray-600 active:bg-gray-100"><ChevronRight className="h-5 w-5" /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 px-2 pb-2">
          {dias.map((d, i) => {
            const sel = d.getTime() === dia.getTime();
            const eHoje = d.getTime() === hoje.getTime();
            const doDia = porDia.get(chaveDia(d)) || [];
            const temAtrasada = doDia.some(t => statusEfetivo(t) === 'atrasada');
            return (
              <button key={i} onClick={() => setDia(d)} aria-pressed={sel}
                aria-label={`${d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}, ${doDia.length} tarefa(s)`}
                className={`flex h-16 flex-col items-center justify-center gap-0.5 rounded-xl ${sel ? 'bg-blue-700 text-white' : eHoje ? 'bg-blue-50 text-blue-800' : 'text-gray-800 active:bg-gray-100'}`}>
                <span className={`text-[11px] font-medium ${sel ? 'text-white/85' : 'text-gray-500'}`}>{DIAS_SEM[i]}</span>
                <span className="text-base font-semibold tabular-nums">{d.getDate()}</span>
                <span className="flex h-1.5 items-center gap-0.5" aria-hidden="true">
                  {doDia.length > 0 && <span className={`h-1.5 w-1.5 rounded-full ${sel ? 'bg-white' : temAtrasada ? 'bg-rose-500' : 'bg-blue-600'}`} />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="mt-4 mb-2 px-1 text-[13px] font-semibold text-gray-700 first-letter:uppercase">
        {ehHoje ? 'Hoje' : dia.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
        <span className="font-normal text-gray-500"> · {lista.length} tarefa{lista.length === 1 ? '' : 's'}</span>
      </p>
      {lista.length === 0 && previstas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-10 text-center text-sm text-gray-600">Nenhuma tarefa neste dia.</div>
      ) : (
        <ul className="space-y-2">
          {lista.map(t => {
            const st = statusEfetivo(t);
            return (
              <CartaoTarefaCelular key={t.id} t={t} gestor={gestor} onAbrir={onAbrir}
                acao={(
                  <div className="border-t border-gray-100 px-4 py-2">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_TAREFA[st].cls}`}>{STATUS_TAREFA[st].rotulo}</span>
                  </div>
                )} />
            );
          })}
          {previstas.map(r => (
            <li key={r.id} className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-3 text-sm text-gray-700">
              {r.nome} <span className="text-xs text-gray-500">· prevista (rotina)</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
