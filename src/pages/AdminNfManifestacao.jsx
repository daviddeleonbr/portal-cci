// Admin CCI — fila de notas enviadas pelos clientes para validação/lançamento.
//
// Tab principal "Pendentes" mostra status_portal='enviada'. Histórico
// (lancada/devolvida) acessível em outras tabs. As notas chegam pela
// sincronização NO SERVIDOR (Edge nf-manifestacao-sync + pg_cron de hora em
// hora); a barra de sincronização mostra a última execução da rede.

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Loader2, AlertCircle, Search, RefreshCw,
  ChevronRight, ChevronDown, Building2, Paperclip,
  CalendarRange, Network, CloudDownload, AlertTriangle,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import * as nfService from '../services/notaManifestacaoService';
import * as mapService from '../services/mapeamentoService';
import * as autosystemService from '../services/autosystemService';
import * as clientesService from '../services/clientesService';
import { CONFERENCIA_CURTA } from '../utils/nfManifestacao';
import { formatCurrency } from '../utils/format';
import { numeroNotaDaChave, serieDaChave, formatNumeroNota } from '../utils/nfe';
import { useAtualizacaoAutomatica } from '../hooks/useAtualizacaoAutomatica';

function inicioMesAtual() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
function hojeStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fmtData(iso) {
  if (!iso) return '—';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '—';
}

function fmtDataHora(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return '—';
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// Tabs: a primeira lista notas que o cliente ainda não enviou (pra a CCI
// cobrar). As demais são pós-processamento.
// 'cobrar' agrupa pendente + em_preenchimento (ambas significam "cliente
// não enviou ainda").
const TABS = [
  { key: 'cobrar',    label: 'Para cobrar',  cor: 'amber',   dot: 'bg-amber-500',
    statusBd: ['pendente', 'em_preenchimento'] },
  { key: 'enviada',   label: 'Pendentes CCI', cor: 'blue',    dot: 'bg-blue-500' },
  { key: 'lancada',   label: 'Lançadas',     cor: 'emerald', dot: 'bg-emerald-500' },
  { key: 'devolvida', label: 'Devolvidas',   cor: 'rose',    dot: 'bg-rose-500' },
];

// Situações da manifestação NFe (campo `situacao_manifestacao` da Quality).
// 0 = sem manifestação ainda; 1 = ciência da operação confirmada.
const SITUACAO_MANIF = {
  0: { label: 'Sem manifestação',         bg: 'bg-amber-50',   text: 'text-amber-700',   dot: 'bg-amber-500' },
  1: { label: 'Confirmação da operação',  bg: 'bg-emerald-50', text: 'text-emerald-700', dot: 'bg-emerald-500' },
};
function pillSituacao(codigo) {
  const cfg = SITUACAO_MANIF[codigo];
  if (!cfg) return { label: codigo == null ? '—' : `Cód ${codigo}`, bg: 'bg-gray-100', text: 'text-gray-600', dot: 'bg-gray-400' };
  return cfg;
}

export default function AdminNfManifestacao() {
  const navigate = useNavigate();
  const [notas, setNotas] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('cobrar');
  const [busca, setBusca] = useState('');
  const [filtroSituacao, setFiltroSituacao] = useState('todas'); // 'todas' | '0' | '1'
  const [dataDe, setDataDe] = useState(inicioMesAtual());
  const [dataAte, setDataAte] = useState(hojeStr());
  const [redes, setRedes] = useState([]);            // Webposto [{ id, nome }]
  const [redesAs, setRedesAs] = useState([]);        // Autosystem [{ id, nome }]
  const [filtroRede, setFiltroRede] = useState('');  // '' (obrigatório escolher) | 'wp:<id>' | 'as:<id>'
  const [empresasRede, setEmpresasRede] = useState([]); // empresas (clientes) da rede escolhida
  const [expandidos, setExpandidos] = useState(() => new Set()); // ids de empresa ABERTOS (padrão: tudo recolhido)
  const [situacaoSync, setSituacaoSync] = useState(null);   // nf_manifestacao_sync_rede da rede escolhida
  const [sincronizando, setSincronizando] = useState(false);
  const [avisoSync, setAvisoSync] = useState(null);          // { tipo: 'ok'|'erro', texto }
  const [verSemEmpresa, setVerSemEmpresa] = useState(false);

  const toggleEmpresa = (id) => setExpandidos(prev => {
    const s = new Set(prev);
    if (s.has(id)) s.delete(id); else s.add(id);
    return s;
  });

  // Carrega redes (Webposto + Autosystem) uma vez pra popular o select.
  useEffect(() => {
    mapService.listarChavesApi().then(setRedes).catch(() => setRedes([]));
    autosystemService.listarRedes().then(rs => setRedesAs((rs || []).filter(r => r.ativo !== false))).catch(() => setRedesAs([]));
  }, []);

  const redeSel = useMemo(() => {
    if (!filtroRede) return null;
    const ehAs = filtroRede.startsWith('as:');
    const id = filtroRede.slice(3);
    return { ehAs, id, chaveApiId: ehAs ? null : id, asRedeId: ehAs ? id : null };
  }, [filtroRede]);

  const carregarSituacao = useCallback(async () => {
    if (!redeSel) { setSituacaoSync(null); return; }
    try {
      setSituacaoSync(await nfService.obterSituacaoSync(redeSel));
    } catch { setSituacaoSync(null); }
  }, [redeSel]);

  useEffect(() => { setAvisoSync(null); setVerSemEmpresa(false); carregarSituacao(); }, [carregarSituacao]);

  // silencioso (tempo real): sem spinner — só relê o que já está em nf_manifestacao.
  const carregar = useCallback(async ({ silencioso = false } = {}) => {
    // Rede é obrigatória — sem seleção não carrega nada.
    if (!filtroRede) { setNotas([]); setEmpresasRede([]); return; }
    if (!silencioso) { setLoading(true); setError(null); }
    try {
      const ehAs = filtroRede.startsWith('as:');
      const redeId = filtroRede.slice(3);

      // Empresas (clientes) da rede escolhida — nós da árvore.
      const todos = await clientesService.listarClientes().catch(() => []);
      const col = ehAs ? 'as_rede_id' : 'chave_api_id';
      const empresas = (todos || [])
        .filter(c => c[col] === redeId)
        .map(c => ({ id: c.id, nome: c.nome, cnpj: c.cnpj, empresa_codigo: c.empresa_codigo }));
      setEmpresasRede(empresas);

      // Webposto e Autosystem compartilham o mesmo pipeline nf_manifestacao.
      // Autosystem NÃO filtra por data: a fila "a manifestar" pode abranger
      // meses (o prazo é longo) — filtrar pelo mês esconderia notas antigas.
      const lista = await nfService.listarParaAdmin({
        dataDe: ehAs ? null : dataDe,
        dataAte: ehAs ? null : dataAte,
        chaveApiId: ehAs ? null : redeId,
        asRedeId:   ehAs ? redeId : null,
      });
      setNotas(lista);
    } catch (err) {
      if (!silencioso) setError(err.message || 'Falha ao carregar');
    } finally { if (!silencioso) setLoading(false); }
  }, [dataDe, dataAte, filtroRede]);

  useEffect(() => { carregar(); }, [carregar]);

  // Tempo real: notas/produtos/anexos mudaram (cliente preencheu, enviou…) ou
  // terminou uma sincronização da rede.
  const recarregarSilencioso = useCallback(() => {
    carregar({ silencioso: true });
    carregarSituacao();
  }, [carregar, carregarSituacao]);
  useAtualizacaoAutomatica({
    canal: `nf-admin-${filtroRede || 'nenhuma'}`,
    tabelas: [
      { table: 'nf_manifestacao' }, { table: 'nf_manifestacao_produto' }, { table: 'nf_manifestacao_arquivo' },
      { table: 'nf_manifestacao_sync_rede' },
    ],
    recarregar: recarregarSilencioso,
    ativo: !!filtroRede,
  });

  const sincronizarAgora = async () => {
    if (!redeSel) return;
    setSincronizando(true);
    setAvisoSync(null);
    try {
      const r = await nfService.sincronizar(redeSel);
      setAvisoSync({ tipo: 'ok', texto: r.mensagem || 'Sincronizado' });
      await Promise.all([carregar({ silencioso: true }), carregarSituacao()]);
    } catch (err) {
      setAvisoSync({ tipo: 'erro', texto: err.message || 'Falha ao sincronizar' });
      carregarSituacao();
    } finally { setSincronizando(false); }
  };

  const alternarAutomatico = async () => {
    if (!redeSel) return;
    const ligar = !situacaoSync?.automatico;
    try {
      await nfService.definirSyncAutomatico({ ...redeSel, ligado: ligar });
      await carregarSituacao();
    } catch (err) {
      setAvisoSync({ tipo: 'erro', texto: err.message || 'Falha ao alterar a sincronização automática' });
    }
  };

  const semEmpresa = Array.isArray(situacaoSync?.nao_atribuidas) ? situacaoSync.nao_atribuidas : [];

  const contagens = useMemo(() => {
    const c = { cobrar: 0, enviada: 0, lancada: 0, devolvida: 0 };
    notas.forEach(n => {
      if (n.status_portal === 'pendente' || n.status_portal === 'em_preenchimento') c.cobrar++;
      else c[n.status_portal] = (c[n.status_portal] || 0) + 1;
    });
    return c;
  }, [notas]);

  const tabAtual = TABS.find(t => t.key === tab);
  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const statusFiltro = tabAtual?.statusBd || [tab];
    return notas
      .filter(n => statusFiltro.includes(n.status_portal))
      .filter(n => {
        // Na aba "Para cobrar" só interessa quem ainda não fez manifestação.
        if (tab === 'cobrar') return Number(n.situacao_manifestacao) === 0;
        if (filtroSituacao === 'todas') return true;
        return String(n.situacao_manifestacao ?? '') === filtroSituacao;
      })
      .filter(n => {
        if (!q) return true;
        return [
          n.razao_social_fornecedor, n.cnpj_fornecedor,
          n.chave_documento, n.cliente?.nome, n.cliente?.cnpj,
        ].some(v => String(v || '').toLowerCase().includes(q));
      });
  }, [notas, tab, tabAtual, busca, filtroSituacao]);

  const totalValor = filtradas.reduce((s, n) => s + Number(n.valor || 0), 0);

  // Árvore: agrupa as notas filtradas por empresa (cliente). Semeia com TODAS
  // as empresas da rede pra que cada uma apareça como nó, mesmo sem notas na
  // aba atual. Notas de empresa fora da lista (defensivo) ganham nó próprio.
  const grupos = useMemo(() => {
    const porEmpresa = new Map();
    for (const e of empresasRede) porEmpresa.set(e.id, { empresa: e, notas: [] });
    for (const n of filtradas) {
      const key = n.cliente?.id || n.cliente_id;
      if (!porEmpresa.has(key)) {
        porEmpresa.set(key, { empresa: { id: key, nome: n.cliente?.nome, cnpj: n.cliente?.cnpj }, notas: [] });
      }
      porEmpresa.get(key).notas.push(n);
    }
    return [...porEmpresa.values()]
      .map(g => ({ ...g, total: g.notas.reduce((s, n) => s + Number(n.valor || 0), 0) }))
      .sort((a, b) => (a.empresa.nome || '').localeCompare(b.empresa.nome || ''));
  }, [empresasRede, filtradas]);

  const tsLabel = tab === 'cobrar' ? 'Sincronizada em'
    : tab === 'enviada' ? 'Enviada em'
    : tab === 'lancada' ? 'Lançada em' : 'Devolvida em';
  const tsDaNota = (n) => tab === 'cobrar' ? n.created_at
    : tab === 'enviada' ? n.enviada_em
    : tab === 'lancada' ? n.lancada_em : n.devolvida_em;

  return (
    <div>
      <PageHeader title="Manifestação de Notas" description="Notas a manifestar — cobrança de clientes, validação e lançamento">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider flex items-center gap-1 whitespace-nowrap">
            <CalendarRange className="h-3 w-3" /> Emissão
          </span>
          <input type="date" value={dataDe} onChange={e => setDataDe(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-xs focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
          <span className="text-[10px] text-gray-400">e</span>
          <input type="date" value={dataAte} onChange={e => setDataAte(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-xs focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
          <select value={filtroRede} onChange={e => setFiltroRede(e.target.value)}
            className={`h-9 rounded-lg border bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-200 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 min-w-[200px] ${
              filtroRede ? 'border-gray-200 dark:border-white/10 focus:border-blue-400' : 'border-amber-300 dark:border-amber-500/40 focus:border-amber-400'
            }`}>
            <option value="">Selecione uma rede…</option>
            {redes.length > 0 && (
              <optgroup label="Webposto">
                {redes.map(r => <option key={`wp:${r.id}`} value={`wp:${r.id}`}>{r.nome}</option>)}
              </optgroup>
            )}
            {redesAs.length > 0 && (
              <optgroup label="Autosystem">
                {redesAs.map(r => <option key={`as:${r.id}`} value={`as:${r.id}`}>{r.nome}</option>)}
              </optgroup>
            )}
          </select>
        </div>
        <button onClick={carregar} disabled={loading}
          aria-label="Atualizar"
          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 sm:px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04] transition-colors disabled:opacity-50 min-w-[44px] justify-center">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Atualizar</span>
        </button>
      </PageHeader>

      {/* Sincronização da rede (no servidor) */}
      {redeSel && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-white/10 mb-4 px-4 py-3">
          <div className="flex items-center gap-3 flex-wrap text-[12.5px]">
            <CloudDownload className="h-4 w-4 text-blue-500 flex-shrink-0" />
            <div className="flex-1 min-w-[220px] text-gray-700 dark:text-gray-300">
              {situacaoSync?.ultimo_sync_em ? (
                <>
                  Última sincronização: <strong>{fmtDataHora(situacaoSync.ultimo_sync_em)}</strong>
                  {situacaoSync.ultimo_ok === false
                    ? <span className="text-rose-600 dark:text-rose-400"> · falhou: {situacaoSync.mensagem}</span>
                    : situacaoSync.mensagem && <span className="text-gray-500 dark:text-gray-400"> · {situacaoSync.mensagem}</span>}
                </>
              ) : <span className="text-gray-500 dark:text-gray-400">Esta rede ainda não foi sincronizada pelo servidor.</span>}
            </div>
            <label className="inline-flex items-center gap-2 text-[12px] text-gray-600 dark:text-gray-300 cursor-pointer select-none"
              title="Busca as notas no ERP de hora em hora (06h–22h)">
              <input type="checkbox" checked={!!situacaoSync?.automatico} onChange={alternarAutomatico}
                className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
              Automática (de hora em hora)
            </label>
            <button onClick={sincronizarAgora} disabled={sincronizando}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 text-white px-3 py-1.5 text-[12px] font-semibold hover:bg-blue-700 disabled:opacity-50">
              <RefreshCw className={`h-3.5 w-3.5 ${sincronizando ? 'animate-spin' : ''}`} />
              {sincronizando ? 'Sincronizando…' : 'Sincronizar agora'}
            </button>
          </div>
          {avisoSync && (
            <p className={`mt-2 text-[12px] ${avisoSync.tipo === 'erro' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
              {avisoSync.texto}
            </p>
          )}
          {semEmpresa.length > 0 && (
            <div className="mt-2 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 px-3 py-2 text-[12px] text-amber-800 dark:text-amber-300">
              <button onClick={() => setVerSemEmpresa(v => !v)} className="inline-flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                {semEmpresa.length} nota(s) do ERP sem empresa correspondente no portal
                {verSemEmpresa ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              <p className="mt-0.5 text-amber-700/90 dark:text-amber-300/80">
                Confira o CNPJ (ou o código) da empresa no cadastro do cliente — sem ele a nota não entra na fila.
              </p>
              {verSemEmpresa && (
                <ul className="mt-2 space-y-1 max-h-56 overflow-y-auto">
                  {semEmpresa.map(n => (
                    <li key={n.chave} className="flex flex-wrap gap-x-3 font-mono text-[11px]">
                      <span>{fmtData(n.data_emissao)}</span>
                      <span className="font-sans">{n.emitente || '—'}</span>
                      <span>{formatCurrency(n.valor)}</span>
                      <span className="font-sans text-amber-700 dark:text-amber-400">
                        empresa no ERP: {n.empresa_nome || '—'} · cód {n.empresa_codigo ?? '—'} · CNPJ {n.empresa_cnpj || '—'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tabs do fluxo nf_manifestacao (Webposto e Autosystem) */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-white/10 mb-4 overflow-hidden">
        <div className="flex items-center gap-1 px-2 border-b border-gray-100 overflow-x-auto">
          {TABS.map(t => {
            const ativo = tab === t.key;
            const n = contagens[t.key] || 0;
            return (
              <button key={t.key} onClick={() => setTab(t.key)}
                className={`flex items-center gap-2 px-4 py-3 text-[12.5px] font-medium border-b-2 transition-colors whitespace-nowrap ${
                  ativo ? `border-${t.cor}-600 text-${t.cor}-700` : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-50/60 dark:hover:bg-white/[0.04]'
                }`}>
                <span className={`h-2 w-2 rounded-full ${t.dot}`} />
                {t.label}
                <span className="text-[10.5px] text-gray-400 dark:text-gray-500">· {n}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Busca + filtro de situação NFe */}
      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input type="text" value={busca} onChange={e => setBusca(e.target.value)}
            placeholder="Buscar por cliente, fornecedor, CNPJ ou chave..."
            className="w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 pl-10 pr-4 py-2.5 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
        </div>
        {tab === 'cobrar' ? (
          <div className="inline-flex items-center gap-1.5 h-[42px] px-3 rounded-lg bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-xs font-medium text-amber-800 dark:text-amber-300 sm:min-w-[220px]">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            Apenas "Sem manifestação"
          </div>
        ) : (
          <select value={filtroSituacao} onChange={e => setFiltroSituacao(e.target.value)}
            className="h-[42px] rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 text-sm font-medium text-gray-700 dark:text-gray-200 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 sm:min-w-[220px]">
            <option value="todas">Todas as situações NFe</option>
            <option value="0">0 · Sem manifestação</option>
            <option value="1">1 · Confirmação da operação</option>
          </select>
        )}
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 rounded-xl p-4 mb-4 text-sm text-red-800 dark:text-red-300 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
          <p>{error}</p>
        </div>
      )}

      {!filtroRede ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-amber-200 dark:border-amber-500/30 p-12 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-500/15 mb-3">
            <Network className="h-6 w-6 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Selecione uma rede</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            Escolha uma rede no seletor acima para ver as empresas e suas notas.
          </p>
        </div>
      ) : loading ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-white/10 p-12 flex items-center justify-center gap-3 text-gray-500">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          <span className="text-sm">Carregando...</span>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200/60 dark:border-white/10 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[1000px]">
              <thead className="bg-gray-50/80 dark:bg-white/[0.03] border-b border-gray-100 dark:border-white/10">
                <tr className="text-left text-[10px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <th className="px-4 py-2.5">{tsLabel}</th>
                  <th className="px-3 py-2.5">Fornecedor</th>
                  <th className="px-3 py-2.5">Nº NF</th>
                  <th className="px-3 py-2.5">Emissão</th>
                  <th className="px-3 py-2.5">Situação NFe</th>
                  <th className="px-3 py-2.5 text-center">Prod.</th>
                  <th className="px-3 py-2.5 text-center">Anexos</th>
                  <th className="px-3 py-2.5 text-right">Valor</th>
                  <th className="px-2 py-2.5" />
                </tr>
              </thead>
              {grupos.map(g => {
                const expandido = expandidos.has(g.empresa.id);
                return (
                  <tbody key={g.empresa.id} className="divide-y divide-gray-100 dark:divide-white/10 border-b border-gray-100 dark:border-white/10">
                    {/* Nó da empresa (branch da árvore) */}
                    <tr onClick={() => toggleEmpresa(g.empresa.id)}
                      className="bg-gray-50/70 dark:bg-white/[0.04] hover:bg-gray-100/70 dark:hover:bg-white/[0.06] cursor-pointer transition-colors">
                      <td colSpan={9} className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          {expandido ? <ChevronDown className="h-4 w-4 text-gray-400 flex-shrink-0" /> : <ChevronRight className="h-4 w-4 text-gray-400 flex-shrink-0" />}
                          <Building2 className="h-4 w-4 text-blue-500 dark:text-blue-400 flex-shrink-0" />
                          <span className="text-[13px] font-semibold text-gray-900 dark:text-gray-100 truncate max-w-[280px]" title={g.empresa.nome}>{g.empresa.nome || '—'}</span>
                          {g.empresa.cnpj && <span className="text-[10.5px] text-gray-400 dark:text-gray-500 font-mono hidden sm:inline">{g.empresa.cnpj}</span>}
                          <span className="ml-auto flex items-center gap-3 text-[11px] text-gray-500 dark:text-gray-400">
                            <span>{g.notas.length} {g.notas.length === 1 ? 'nota' : 'notas'}</span>
                            <span className="font-mono tabular-nums font-semibold text-gray-700 dark:text-gray-300">{formatCurrency(g.total)}</span>
                          </span>
                        </div>
                      </td>
                    </tr>

                    {/* Folhas: as notas da empresa */}
                    {expandido && (g.notas.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-3 py-3 pl-12 text-[12px] text-gray-400 dark:text-gray-500 italic">
                          Nenhuma nota nesta categoria.
                        </td>
                      </tr>
                    ) : g.notas.map(n => (
                      <tr key={n.id}
                        onClick={() => navigate(`/admin/fiscal/manifestacao/${n.id}`)}
                        className="hover:bg-blue-50/30 dark:hover:bg-blue-500/[0.07] cursor-pointer transition-colors">
                        <td className="px-4 py-3 pl-12 font-mono tabular-nums text-[12px] text-gray-700 dark:text-gray-300 whitespace-nowrap">
                          {fmtDataHora(tsDaNota(n))}
                          {n.status_portal === 'lancada' && n.lancada_origem === 'erp' && (
                            <span className="block font-sans text-[10px] text-emerald-700 dark:text-emerald-400"
                              title="A sincronização encontrou a entrada desta nota no ERP">
                              pelo ERP · {CONFERENCIA_CURTA[n.lancada_conferencia] || '—'}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <p className="text-[12.5px] text-gray-800 dark:text-gray-200 truncate max-w-[220px]" title={n.razao_social_fornecedor}>{n.razao_social_fornecedor || '—'}</p>
                          <p className="text-[10.5px] text-gray-400 dark:text-gray-500 font-mono">{n.cnpj_fornecedor || '—'}</p>
                        </td>
                        <td className="px-3 py-3">
                          {(() => {
                            const num = numeroNotaDaChave(n.chave_documento);
                            const ser = serieDaChave(n.chave_documento);
                            return (
                              <>
                                <p className="font-mono tabular-nums text-[12.5px] font-semibold text-gray-900 dark:text-gray-100">
                                  {num != null ? formatNumeroNota(num) : '—'}
                                </p>
                                <p className="text-[10px] text-gray-400 dark:text-gray-500 font-mono">
                                  {ser != null ? `série ${ser}` : '—'}
                                </p>
                              </>
                            );
                          })()}
                        </td>
                        <td className="px-3 py-3 font-mono tabular-nums text-[12px] text-gray-700 dark:text-gray-300">{fmtData(n.data_emissao)}</td>
                        <td className="px-3 py-3">
                          {(() => {
                            const sit = pillSituacao(n.situacao_manifestacao);
                            return (
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium whitespace-nowrap ${sit.bg} ${sit.text}`}>
                                <span className={`h-1.5 w-1.5 rounded-full ${sit.dot}`} />
                                {sit.label}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-3 py-3 text-center font-mono tabular-nums text-[12px] text-gray-700 dark:text-gray-300">{n.qtdProdutos}</td>
                        <td className="px-3 py-3 text-center text-[11px] text-gray-700 dark:text-gray-300">
                          <span className="inline-flex items-center gap-1">
                            <Paperclip className="h-3 w-3 text-gray-400" />
                            NF {n.qtdNotaFiscal} · Bol {n.qtdBoleto}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-[12.5px] font-semibold text-gray-900 dark:text-gray-100">{formatCurrency(n.valor)}</td>
                        <td className="px-2 py-3">
                          <ChevronRight className="h-4 w-4 text-gray-300 dark:text-gray-600" />
                        </td>
                      </tr>
                    )))}
                  </tbody>
                );
              })}
              <tfoot className="bg-gray-50/60 dark:bg-white/[0.03] border-t-2 border-gray-200 dark:border-white/10">
                <tr className="font-semibold">
                  <td colSpan={7} className="px-4 py-2 text-[11.5px] text-gray-700 dark:text-gray-300">
                    {grupos.length} {grupos.length === 1 ? 'empresa' : 'empresas'} · {filtradas.length} {filtradas.length === 1 ? 'nota' : 'notas'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-[12.5px] text-gray-900 dark:text-gray-100">{formatCurrency(totalValor)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
