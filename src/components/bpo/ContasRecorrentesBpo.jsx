// BPO › Contas a pagar › Contas recorrentes (só CCI; migration 256).
// Lembretes para LANÇAR no sistema do cliente as contas que se repetem (aluguel dia 5,
// energia dia 20, IPVA em 15/01…). Cada ocorrência fica pendente até alguém marcar
// "Lançado no sistema" (ou "Não haverá"); depois de lançada vira título no ERP e segue
// o fluxo normal do Contas a pagar. Aparece em: aba "Contas recorrentes", seção do
// "Do dia" (lembretes cuja antecedência já começou) e marcador no calendário da Agenda.
// O sino avisa pelo job do banco (bpo_cp_recorrentes_avisar).
import { useMemo, useState } from 'react';
import {
  AlertTriangle, Ban, CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, Circle, Loader2, Pencil, Plus, Repeat, Undo2, X,
} from 'lucide-react';
import Modal from '../ui/Modal';
import { formatCurrency } from '../../utils/format';
import {
  DIAS_SEMANA, FREQ_RECORRENTE, datasDaConta, descreverRecorrencia, somarDias, validarRecorrente,
} from '../../utils/contasRecorrentes';
import { isoDate } from '../../utils/diasUteis';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const dataBR = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '—');

const SITUACAO_REC = {
  pendente: { rotulo: 'A lançar', Icone: Circle, chip: 'bg-violet-50 text-violet-800 ring-violet-200 dark:text-violet-200 dark:ring-violet-500/30' },
  atrasada: { rotulo: 'Atrasada', Icone: AlertTriangle, chip: 'bg-red-50 text-red-700 ring-red-200 dark:text-red-300 dark:ring-red-500/30' },
  lancado: { rotulo: 'Lançado no sistema', Icone: CheckCircle2, chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:text-emerald-300 dark:ring-emerald-500/30' },
  nao_havera: { rotulo: 'Não haverá', Icone: Ban, chip: 'bg-gray-100 text-gray-600 ring-gray-200 dark:ring-white/10' },
};
const chaveSit = (o) => (o.atrasada ? 'atrasada' : o.situacao);
function ChipRec({ o }) {
  const c = SITUACAO_REC[chaveSit(o)];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${c.chip}`}>
      <c.Icone className="h-3 w-3" aria-hidden="true" /> {c.rotulo}
    </span>
  );
}

// ─── Linha de ocorrência ─────────────────────────────────────
function LinhaOcorrencia({ o, mostrarEmpresa, nomeEmpresa, onMarcar, onDesfazer, salvando }) {
  const r = o.recorrente;
  return (
    <li className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-semibold text-gray-900">{r.descricao}</p>
          <ChipRec o={o} />
        </div>
        <p className="truncate text-xs text-gray-600">
          {[
            `Vence ${dataBR(o.data)}${o.vencimentoEfetivo !== o.data ? ` (paga ${dataBR(o.vencimentoEfetivo).slice(0, 5)})` : ''}`,
            r.fornecedor || null,
            mostrarEmpresa ? nomeEmpresa.get(o.clienteId) : null,
            o.marcacao ? `${o.situacao === 'lancado' ? 'Lançado' : 'Marcado'} por ${o.marcacao.marcado_por_nome || '—'} em ${new Date(o.marcacao.marcado_em).toLocaleDateString('pt-BR')}` : null,
          ].filter(Boolean).join(' · ')}
        </p>
        {o.marcacao?.observacao && <p className="mt-0.5 text-xs text-gray-700">{o.marcacao.observacao}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-sm font-bold tabular-nums text-gray-900">{o.valor != null ? formatCurrency(o.valor) : '—'}</span>
        {o.situacao === 'pendente' ? (
          <>
            <button type="button" disabled={salvando} onClick={() => onMarcar(o, 'lancado')}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Lançado
            </button>
            <button type="button" disabled={salvando} onClick={() => onMarcar(o, 'nao_havera')} title="Não haverá esta conta neste período"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-gray-200 px-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-50">
              <Ban className="h-3.5 w-3.5" aria-hidden="true" /> Não haverá
            </button>
          </>
        ) : (
          <button type="button" disabled={salvando} onClick={() => onDesfazer(o)} title="Voltar para a lançar"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-gray-200 px-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-50">
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Desfazer
          </button>
        )}
      </div>
    </li>
  );
}

// ─── Seção do "Do dia" / dia da agenda ───────────────────────
// itens: ocorrências a mostrar (no "Do dia": lembretesDoDia; na agenda: as do dia)
export function SecaoRecorrentes({ titulo, subtitulo, itens, empresas, onMarcar, onDesfazer, onVerTodas, salvando }) {
  const nomeEmpresa = useMemo(() => new Map((empresas || []).map(e => [e.id, e.nome])), [empresas]);
  if (!itens.length) return null;
  const total = itens.reduce((s, o) => s + (o.valor || 0), 0);
  return (
    <section className="overflow-hidden rounded-2xl border border-violet-200 bg-white shadow-sm dark:border-violet-500/30">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-violet-100 bg-violet-50/60 px-4 py-2.5">
        <div>
          <p className="flex items-center gap-1.5 text-sm font-bold text-violet-900 dark:text-violet-200"><Repeat className="h-4 w-4" aria-hidden="true" />{titulo}</p>
          {subtitulo && <p className="text-xs text-violet-800/80 dark:text-violet-300/80">{subtitulo}</p>}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold tabular-nums text-violet-900 dark:text-violet-200">{itens.length} · {formatCurrency(total)}</span>
          {onVerTodas && <button type="button" onClick={onVerTodas} className="text-xs font-semibold text-violet-800 hover:underline dark:text-violet-200">Ver todas</button>}
        </div>
      </div>
      <ul className="divide-y divide-gray-100">
        {itens.map(o => (
          <LinhaOcorrencia key={o.chave} o={o} mostrarEmpresa={(empresas || []).length > 1} nomeEmpresa={nomeEmpresa}
            onMarcar={onMarcar} onDesfazer={onDesfazer} salvando={salvando} />
        ))}
      </ul>
    </section>
  );
}

// ─── Aba "Contas recorrentes" ────────────────────────────────
export function AbaRecorrentes({ dados, empresas, empresaFiltro, busca, hoje, mes, setMes, salvando, onNova, onEditar, onMarcar, onDesfazer }) {
  const nomeEmpresa = useMemo(() => new Map((empresas || []).map(e => [e.id, e.nome])), [empresas]);
  const q = busca.trim().toLowerCase();
  const casa = (r) => (!empresaFiltro || r.cliente_id === empresaFiltro)
    && (!q || [r.descricao, r.fornecedor, r.observacao].some(x => x?.toLowerCase().includes(q)));
  const contas = dados.recorrentes.filter(casa);
  const doMes = dados.ocorrencias.filter(o => o.data.startsWith(mes) && casa(o.recorrente));
  // atrasadas de meses anteriores continuam no topo até alguém marcar
  const atrasadasAntes = dados.ocorrencias.filter(o => o.atrasada && o.data < `${mes}-01` && casa(o.recorrente));
  const [ano, m] = mes.split('-').map(Number);
  const mover = (d) => { const n = new Date(ano, m - 1 + d, 1); setMes(`${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`); };
  const multi = (empresas || []).length > 1;
  const pend = doMes.filter(o => o.situacao === 'pendente');

  return (
    <div className="space-y-4">
      {dados.erro && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">Não foi possível carregar as contas recorrentes: {dados.erro}</p>}

      {atrasadasAntes.length > 0 && (
        <SecaoRecorrentes titulo="Atrasadas de meses anteriores" subtitulo="Ainda não marcadas como lançadas"
          itens={atrasadasAntes} empresas={empresas} onMarcar={onMarcar} onDesfazer={onDesfazer} salvando={salvando} />
      )}

      <section className="overflow-hidden rounded-2xl border border-gray-200/60 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => mover(-1)} aria-label="Mês anterior" className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 hover:bg-gray-50">
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div>
              <p className="text-sm font-bold text-gray-900">{MESES[m - 1]} de {ano}</p>
              <p className="text-xs text-gray-600">{doMes.length} ocorrência(s) · {pend.length} a lançar</p>
            </div>
            <button type="button" onClick={() => mover(1)} aria-label="Próximo mês" className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 hover:bg-gray-50">
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
            {mes !== hoje.slice(0, 7) && (
              <button type="button" onClick={() => setMes(hoje.slice(0, 7))} className="h-8 rounded-lg border border-gray-200 px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50">Hoje</button>
            )}
          </div>
          <button type="button" onClick={onNova}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-700 px-3 text-sm font-semibold text-white hover:bg-blue-800">
            <Plus className="h-4 w-4" aria-hidden="true" /> Nova conta recorrente
          </button>
        </div>
        {!dados.carregado ? (
          <p className="flex items-center gap-2 px-4 py-6 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Carregando…</p>
        ) : doMes.length === 0 ? (
          <p className="px-4 py-6 text-sm text-gray-600">{contas.length ? 'Nenhuma ocorrência neste mês.' : 'Nenhuma conta recorrente cadastrada. Use "Nova conta recorrente".'}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {doMes.map(o => (
              <LinhaOcorrencia key={o.chave} o={o} mostrarEmpresa={multi} nomeEmpresa={nomeEmpresa}
                onMarcar={onMarcar} onDesfazer={onDesfazer} salvando={salvando} />
            ))}
          </ul>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-200/60 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-4 py-3">
          <p className="text-sm font-bold text-gray-900">Contas cadastradas ({contas.length})</p>
          <p className="text-xs text-gray-600">O lembrete começa alguns dias antes do vencimento (antecedência) e continua até alguém marcar.</p>
        </div>
        {contas.length === 0 ? (
          <p className="px-4 py-6 text-sm text-gray-600">Nenhuma conta.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {contas.map(r => (
              <li key={r.id} className={`flex items-start gap-3 px-4 py-2.5 ${r.ativo ? '' : 'opacity-60'}`}>
                <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-gray-900">
                    {r.descricao}{!r.ativo && <span className="ml-2 text-xs font-normal text-gray-500">(pausada)</span>}
                  </p>
                  <p className="truncate text-xs text-gray-600">
                    {[descreverRecorrencia(r), `lembrar ${r.antecedencia_dias} dia(s) antes`, r.fornecedor, multi ? nomeEmpresa.get(r.cliente_id) : null].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-gray-900">{r.valor_previsto != null ? formatCurrency(Number(r.valor_previsto)) : '—'}</span>
                <button type="button" onClick={() => onEditar(r)} aria-label={`Editar ${r.descricao}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-blue-700">
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// ─── Cadastro ────────────────────────────────────────────────
const VAZIO = { descricao: '', fornecedor: '', valor_previsto: '', frequencia: 'dias_mes', dias_mes: [], dias_semana: [], dias_ano: [], antecedencia_dias: 3, observacao: '', ativo: true };
const ANTECEDENCIAS = [[0, 'No dia'], [1, '1 dia'], [3, '3 dias'], [5, '5 dias'], [7, '7 dias'], [10, '10 dias']];
const SEM_ABREV = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaSemanaCurto = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return SEM_ABREV[new Date(y, m - 1, d).getDay()]; };

// Estilos que acompanham o tema (o index.css não converte ring-gray-200 no escuro)
// sem largura: cada campo diz a sua (w-full x w-16 brigavam e o w-full ganhava)
const INP = 'h-10 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-teal-500/30';
const LBL = 'mb-1.5 block text-xs font-semibold text-gray-700 dark:text-slate-300';
const OPC = 'font-normal text-gray-400 dark:text-slate-500';
const SECAO = 'rounded-xl border border-gray-200/70 bg-gray-50/60 p-4 dark:border-white/10 dark:bg-white/[0.03]';
const TITULO_SECAO = 'mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400';
const pill = (ativo) => `rounded-lg text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${ativo
  ? 'bg-blue-700 text-white shadow-sm'
  : 'bg-white text-gray-700 hover:bg-gray-100 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'}`;

export function ModalRecorrente({ inicial, empresas, empresaPadrao, salvando, erro, onFechar, onSalvar, onExcluir }) {
  const [f, setF] = useState(() => ({ ...VAZIO, cliente_id: empresaPadrao || '', ...inicial, valor_previsto: inicial?.valor_previsto ?? '' }));
  const [erroLocal, setErroLocal] = useState(null);
  const [novaData, setNovaData] = useState({ d: '', m: '' });
  const [confirmarExcluir, setConfirmarExcluir] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const alternarLista = (k, v) => setF(x => ({ ...x, [k]: x[k].includes(v) ? x[k].filter(y => y !== v) : [...x[k], v] }));
  const salvar = () => {
    const e = validarRecorrente(f);
    if (e) { setErroLocal(e); return; }
    setErroLocal(null);
    onSalvar(f);
  };
  const addData = () => {
    const d = Number(novaData.d), m = Number(novaData.m);
    if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12)) { setErroLocal('Data no ano inválida.'); return; }
    const v = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (!f.dias_ano.includes(v)) set('dias_ano', [...f.dias_ano, v].sort());
    setNovaData({ d: '', m: '' });
    setErroLocal(null);
  };
  // Prévia: próximos vencimentos e quando o lembrete começa
  const hojeIso = isoDate(new Date());
  const proximos = useMemo(() => {
    const ant = Number(f.antecedencia_dias) || 0;
    return datasDaConta({ ...f, inicio: null }, hojeIso, somarDias(hojeIso, 400)).slice(0, 4)
      .map(d => ({ d, lembrar: somarDias(d, -ant) }));
  }, [f, hojeIso]);
  const temDia = (f.frequencia === 'dias_mes' && f.dias_mes.length) || (f.frequencia === 'dias_semana' && f.dias_semana.length) || (f.frequencia === 'dias_ano' && f.dias_ano.length);
  const ant = Number(f.antecedencia_dias) || 0;
  const msg = erroLocal || erro;

  return (
    <Modal open onClose={onFechar} title={inicial?.id ? 'Editar conta recorrente' : 'Nova conta recorrente'} size="lg"
      footer={(
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {inicial?.id && onExcluir && (!confirmarExcluir ? (
              <button type="button" onClick={() => setConfirmarExcluir(true)} className="text-sm font-semibold text-red-600 hover:underline dark:text-red-400">Excluir conta</button>
            ) : (
              <span className="flex items-center gap-2 text-sm">
                <span className="text-gray-700 dark:text-slate-300">Excluir a conta e o histórico?</span>
                <button type="button" disabled={salvando} onClick={() => onExcluir(inicial)} className="rounded-md bg-red-600 px-2 py-1 font-semibold text-white hover:bg-red-700 disabled:opacity-50">Excluir</button>
                <button type="button" onClick={() => setConfirmarExcluir(false)} className="text-gray-500 hover:underline dark:text-slate-400">Cancelar</button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onFechar} className="h-10 rounded-lg border border-gray-200 px-4 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5">Cancelar</button>
            <button type="button" onClick={salvar} disabled={salvando}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
              {salvando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} {inicial?.id ? 'Salvar alterações' : 'Cadastrar conta'}
            </button>
          </div>
        </div>
      )}>
      <div className="space-y-4">
        {/* 1. A conta */}
        <section className={SECAO}>
          <p className={TITULO_SECAO}><Repeat className="h-3.5 w-3.5" aria-hidden="true" /> A conta</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {(empresas || []).length > 1 && (
              <div className="sm:col-span-2">
                <label className={LBL} htmlFor="rec-emp">Empresa</label>
                <select id="rec-emp" value={f.cliente_id} onChange={e => set('cliente_id', e.target.value)} className={`${INP} w-full`}>
                  <option value="">Escolha a empresa…</option>
                  {empresas.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
                </select>
              </div>
            )}
            <div className="sm:col-span-2">
              <label className={LBL} htmlFor="rec-desc">Descrição</label>
              <input id="rec-desc" value={f.descricao} onChange={e => set('descricao', e.target.value)} maxLength={200} placeholder="Ex.: Aluguel do posto" autoFocus className={`${INP} w-full`} />
            </div>
            <div>
              <label className={LBL} htmlFor="rec-forn">Fornecedor <span className={OPC}>(opcional)</span></label>
              <input id="rec-forn" value={f.fornecedor || ''} onChange={e => set('fornecedor', e.target.value)} maxLength={200} placeholder="Ex.: Imobiliária Central" className={`${INP} w-full`} />
            </div>
            <div>
              <label className={LBL} htmlFor="rec-valor">Valor previsto <span className={OPC}>(opcional)</span></label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400 dark:text-slate-500">R$</span>
                <input id="rec-valor" type="number" min="0" step="0.01" inputMode="decimal" value={f.valor_previsto} onChange={e => set('valor_previsto', e.target.value)}
                  placeholder="0,00" className={`${INP} w-full pl-9 tabular-nums`} />
              </div>
            </div>
          </div>
        </section>

        {/* 2. Quando vence */}
        <section className={SECAO}>
          <p className={TITULO_SECAO}><CalendarClock className="h-3.5 w-3.5" aria-hidden="true" /> Quando vence</p>
          <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-gray-200/60 p-1 dark:bg-black/20" role="radiogroup" aria-label="Tipo de recorrência">
            {FREQ_RECORRENTE.map(fr => (
              <button key={fr.k} type="button" role="radio" aria-checked={f.frequencia === fr.k} onClick={() => set('frequencia', fr.k)}
                className={`rounded-lg px-2 py-1.5 text-sm font-semibold transition ${f.frequencia === fr.k
                  ? 'bg-white text-gray-900 shadow-sm dark:bg-white/15 dark:text-white'
                  : 'text-gray-600 hover:text-gray-900 dark:text-slate-400 dark:hover:text-slate-200'}`}>
                {fr.rot}
              </button>
            ))}
          </div>

          {f.frequencia === 'dias_mes' && (
            <div>
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: 31 }, (_, i) => i + 1).map(d => (
                  <button key={d} type="button" aria-pressed={f.dias_mes.includes(d)} onClick={() => alternarLista('dias_mes', d)}
                    className={`${pill(f.dias_mes.includes(d))} h-9 tabular-nums`}>{d}</button>
                ))}
              </div>
              <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">Pode escolher vários dias. 29, 30 e 31 caem no último dia nos meses mais curtos.</p>
            </div>
          )}
          {f.frequencia === 'dias_semana' && (
            <div className="grid grid-cols-7 gap-1.5">
              {DIAS_SEMANA.map(d => (
                <button key={d.v} type="button" aria-pressed={f.dias_semana.includes(d.v)} onClick={() => alternarLista('dias_semana', d.v)}
                  className={`${pill(f.dias_semana.includes(d.v))} h-10`}>{d.rot}</button>
              ))}
            </div>
          )}
          {f.frequencia === 'dias_ano' && (
            <div>
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className={LBL} htmlFor="rec-ano-d">Dia</label>
                  <input id="rec-ano-d" type="number" min="1" max="31" value={novaData.d} onChange={e => setNovaData(x => ({ ...x, d: e.target.value }))} className={`${INP} w-20`} />
                </div>
                <div className="min-w-0 flex-1">
                  <label className={LBL} htmlFor="rec-ano-m">Mês</label>
                  <select id="rec-ano-m" value={novaData.m} onChange={e => setNovaData(x => ({ ...x, m: e.target.value }))} className={`${INP} w-full`}>
                    <option value="">Escolha…</option>
                    {MESES.map((nm, i) => <option key={nm} value={i + 1}>{nm}</option>)}
                  </select>
                </div>
                <button type="button" onClick={addData}
                  className="inline-flex h-10 items-center gap-1 rounded-lg bg-blue-700 px-3 text-sm font-semibold text-white hover:bg-blue-800">
                  <Plus className="h-4 w-4" aria-hidden="true" /> Adicionar
                </button>
              </div>
              {f.dias_ano.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {f.dias_ano.map(x => (
                    <span key={x} className="inline-flex items-center gap-1 rounded-full bg-blue-700 py-1 pl-3 pr-1.5 text-xs font-semibold text-white">
                      {x.slice(3)}/{x.slice(0, 2)}
                      <button type="button" onClick={() => set('dias_ano', f.dias_ano.filter(y => y !== x))} aria-label={`Remover ${x.slice(3)}/${x.slice(0, 2)}`}
                        className="rounded-full p-0.5 hover:bg-white/20"><X className="h-3 w-3" aria-hidden="true" /></button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* 3. Lembrete */}
        <section className={SECAO}>
          <p className={TITULO_SECAO}><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Lembrete</p>
          <p className={LBL}>Começar a lembrar</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {ANTECEDENCIAS.map(([v, r]) => (
              <button key={v} type="button" aria-pressed={ant === v} onClick={() => set('antecedencia_dias', v)} className={`${pill(ant === v)} h-9 px-3`}>{r}</button>
            ))}
            <span className="ml-1 inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-gray-600 dark:text-slate-400">
              ou
              <input type="number" min="0" max="31" aria-label="Dias de antecedência" value={f.antecedencia_dias}
                onChange={e => set('antecedencia_dias', e.target.value === '' ? '' : Number(e.target.value))} className={`${INP} h-9 w-16 text-center`} />
              dias antes
            </span>
          </div>
          <p className="mt-2 text-xs text-gray-600 dark:text-slate-400">
            O aviso aparece {ant ? `${ant} dia${ant > 1 ? 's' : ''} antes do vencimento` : 'no dia do vencimento'} — no topo do Contas a pagar, no cabeçalho do sistema e no sino — e <strong className="font-semibold text-gray-800 dark:text-slate-200">fica até alguém marcar “Lançado no sistema”</strong>.
          </p>

          <div className="mt-3 rounded-lg border border-dashed border-gray-300 bg-white px-3 py-2.5 dark:border-white/15 dark:bg-white/[0.03]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">Próximos vencimentos · {descreverRecorrencia(f).replace('Personalizada (sem dias)', 'Escolha os dias acima').replace('Personalizada (sem datas)', 'Adicione as datas acima')}</p>
            {temDia ? (
              <ul className="mt-1.5 divide-y divide-gray-100 dark:divide-white/5">
                {proximos.map(p => (
                  <li key={p.d} className="flex items-center justify-between gap-3 py-1 text-xs">
                    <span className="font-semibold tabular-nums text-gray-900 dark:text-slate-100">{diaSemanaCurto(p.d)} {dataBR(p.d)}</span>
                    <span className="text-gray-500 dark:text-slate-400">{ant ? `começa a avisar em ${diaSemanaCurto(p.lembrar)} ${dataBR(p.lembrar).slice(0, 5)}` : 'avisa no dia'}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Os próximos vencimentos aparecem aqui.</p>
            )}
          </div>
        </section>

        <div>
          <label className={LBL} htmlFor="rec-obs">Observação <span className={OPC}>(opcional)</span></label>
          <textarea id="rec-obs" value={f.observacao || ''} onChange={e => set('observacao', e.target.value)} maxLength={500} rows={2}
            placeholder="Ex.: boleto chega por e-mail; conferir reajuste anual"
            className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-100 dark:placeholder:text-slate-500" />
        </div>
        {inicial?.id && (
          <label className="flex items-start gap-2 text-sm text-gray-800 dark:text-slate-200">
            <input type="checkbox" checked={f.ativo} onChange={e => set('ativo', e.target.checked)} className="mt-0.5 h-4 w-4 accent-blue-700" />
            <span>Ativa <span className="text-gray-500 dark:text-slate-400">— desmarque para pausar os lembretes sem apagar o histórico</span></span>
          </label>
        )}
        {msg && <p className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{msg}</p>}
      </div>
    </Modal>
  );
}

// ─── Marcar ocorrência ───────────────────────────────────────
export function ModalMarcar({ dados, salvando, erro, onFechar, onConfirmar }) {
  const { o, situacao } = dados;
  const [valor, setValor] = useState(o.valor ?? '');
  const [obs, setObs] = useState('');
  const lancado = situacao === 'lancado';
  return (
    <Modal open onClose={onFechar} title={lancado ? 'Marcar como lançado no sistema' : 'Marcar como "não haverá"'} size="sm"
      footer={(
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onFechar} className="h-10 rounded-lg border border-gray-200 px-4 text-sm font-semibold text-gray-700 hover:bg-gray-50">Cancelar</button>
          <button type="button" disabled={salvando} onClick={() => onConfirmar({ valor: lancado ? valor : null, observacao: obs })}
            className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-white disabled:opacity-50 ${lancado ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-gray-700 hover:bg-gray-800'}`}>
            {salvando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Confirmar
          </button>
        </div>
      )}>
      <div className="space-y-3">
        <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
          <p className="text-sm font-semibold text-gray-900">{o.recorrente.descricao}</p>
          <p className="text-xs text-gray-600">Vence {dataBR(o.data)}{o.recorrente.fornecedor ? ` · ${o.recorrente.fornecedor}` : ''}</p>
        </div>
        {lancado && (
          <label className="block text-xs font-semibold text-gray-700">Valor lançado <span className="font-normal text-gray-500">(opcional)</span>
            <input type="number" min="0" step="0.01" inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm" />
          </label>
        )}
        <label className="block text-xs font-semibold text-gray-700">{lancado ? 'Observação' : 'Motivo'} <span className="font-normal text-gray-500">(opcional)</span>
          <textarea value={obs} onChange={e => setObs(e.target.value)} maxLength={500} rows={2}
            className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm" />
        </label>
        {lancado && <p className="text-xs text-gray-600">Depois de lançada, a conta aparece como título no Contas a pagar e segue o fluxo normal (incluir no banco e autorizar).</p>}
        {erro && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{erro}</p>}
      </div>
    </Modal>
  );
}
