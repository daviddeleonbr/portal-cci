// Admin CCI — fila de notas a manifestar de TODAS as redes (ou de uma).
//
// As notas chegam pela sincronização NO SERVIDOR (Edge nf-manifestacao-sync +
// pg_cron de hora em hora). Abas pelo andamento: Para cobrar (cliente não
// enviou), Aguardando lançamento, Em lançamento (alguém da CCI começou), Lançadas,
// Devolvidas e "Sem entrada no ERP" (lançada à mão, mas o ERP não mostra).
// As notas em aberto vêm de qualquer data; o período vale para lançadas e
// devolvidas. Exporta a aba em CSV ou PDF. Com uma rede escolhida: situação da
// sincronização, automática liga/desliga e as regras da conferência da rede.

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Loader2, AlertCircle, Search, RefreshCw,
  ChevronRight, ChevronDown, Building2, Paperclip,
  CalendarRange, CloudDownload, AlertTriangle, FileDown, ShieldCheck, UserCheck, KeyRound, Fuel,
} from 'lucide-react';
import ModalCertificados from '../components/nf/ModalCertificados';
import ModalFornecedoresCombustivel from '../components/nf/ModalFornecedoresCombustivel';
import Toast from '../components/ui/Toast';
import { useAdminSession } from '../hooks/useAuth';
import { nivelAdmin } from '../services/usuariosSistemaService';
import PageHeader from '../components/ui/PageHeader';
import AbasPagina from '../components/ui/AbasPagina';
import FiltrosFlutuantes from '../components/ui/FiltrosFlutuantes';
import * as nfService from '../services/notaManifestacaoService';
import * as mapService from '../services/mapeamentoService';
import * as autosystemService from '../services/autosystemService';
import * as clientesService from '../services/clientesService';
import {
  CONFERENCIA_CURTA, abaDaNota, lancadaSemEntradaNoErp, linhaExportacao, paraCsv,
} from '../utils/nfManifestacao';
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

const TABS = [
  { key: 'cobrar',        label: 'Para cobrar',            cor: 'amber',   dot: 'bg-amber-500',   ts: 'Sincronizada em', campoTs: 'created_at' },
  { key: 'aguardando',    label: 'Aguardando lançamento',  cor: 'blue',    dot: 'bg-blue-500',    ts: 'Enviada em',      campoTs: 'enviada_em' },
  { key: 'em_lancamento', label: 'Em lançamento',          cor: 'indigo',  dot: 'bg-indigo-500',  ts: 'Começou em',      campoTs: 'lancamento_iniciado_em' },
  { key: 'lancada',       label: 'Lançadas',               cor: 'emerald', dot: 'bg-emerald-500', ts: 'Lançada em',      campoTs: 'lancada_em' },
  { key: 'devolvida',     label: 'Devolvidas',             cor: 'rose',    dot: 'bg-rose-500',    ts: 'Devolvida em',    campoTs: 'devolvida_em' },
  { key: 'sem_erp',       label: 'Sem entrada no ERP',     cor: 'orange',  dot: 'bg-orange-500',  ts: 'Lançada em',      campoTs: 'lancada_em',
    dica: 'Marcadas como lançadas pela CCI, mas a sincronização não achou a entrada no ERP' },
];

// Situações da manifestação NFe (campo `situacao_manifestacao`).
const SITUACAO_MANIF = {
  0: { label: 'Sem manifestação',         bg: 'bg-amber-50',   text: 'text-amber-700',   dot: 'bg-amber-500' },
  1: { label: 'Confirmação da operação',  bg: 'bg-emerald-50', text: 'text-emerald-700', dot: 'bg-emerald-500' },
};
function pillSituacao(codigo) {
  const cfg = SITUACAO_MANIF[codigo];
  if (!cfg) return { label: codigo == null ? '—' : `Cód ${codigo}`, bg: 'bg-gray-100', text: 'text-gray-600', dot: 'bg-gray-400' };
  return cfg;
}

const COLUNAS_EXPORT = [
  { campo: 'rede', titulo: 'Rede' }, { campo: 'empresa', titulo: 'Empresa' },
  { campo: 'fornecedor', titulo: 'Fornecedor' }, { campo: 'cnpj_fornecedor', titulo: 'CNPJ fornecedor' },
  { campo: 'numero', titulo: 'Nº NF' }, { campo: 'serie', titulo: 'Série' }, { campo: 'emissao', titulo: 'Emissão' },
  { campo: 'valor', titulo: 'Valor' }, { campo: 'situacao', titulo: 'Situação' }, { campo: 'lancando', titulo: 'Lançando' },
  { campo: 'chave', titulo: 'Chave' },
];

function baixarArquivo(conteudo, nome, tipo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AdminNfManifestacao() {
  const navigate = useNavigate();
  const [notas, setNotas] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('aguardando');
  const [busca, setBusca] = useState('');
  const [filtroSituacao, setFiltroSituacao] = useState('todas'); // 'todas' | '0' | '1'
  const [dataDe, setDataDe] = useState(inicioMesAtual());
  const [dataAte, setDataAte] = useState(hojeStr());
  const [redes, setRedes] = useState([]);            // Webposto [{ id, nome }]
  const [redesAs, setRedesAs] = useState([]);        // Autosystem [{ id, nome }]
  const [filtroRede, setFiltroRede] = useState('');  // '' = todas | 'wp:<id>' | 'as:<id>'
  const [empresasRede, setEmpresasRede] = useState([]); // empresas da rede escolhida (nós da árvore)
  const [expandidos, setExpandidos] = useState(() => new Set());
  const [situacoes, setSituacoes] = useState([]);    // nf_manifestacao_sync_rede de todas as redes
  const [sincronizando, setSincronizando] = useState(null); // id da rede sincronizando
  const [avisoSync, setAvisoSync] = useState(null);  // { tipo: 'ok'|'erro', texto }
  const [verSemEmpresa, setVerSemEmpresa] = useState(false);
  const [verRedes, setVerRedes] = useState(false);
  const [regras, setRegras] = useState(null);
  const [salvandoRegras, setSalvandoRegras] = useState(false);
  const [verCertificados, setVerCertificados] = useState(false);
  const [verCombustivel, setVerCombustivel] = useState(false);
  const [toast, setToast] = useState(null);
  const nivel = nivelAdmin(useAdminSession()?.usuario);
  const ehN3 = nivel === 3;
  const ehN2ouN3 = nivel === 2 || nivel === 3; // incluir certificado A1

  const toggleEmpresa = (id) => setExpandidos(prev => {
    const s = new Set(prev);
    if (s.has(id)) s.delete(id); else s.add(id);
    return s;
  });

  useEffect(() => {
    mapService.listarChavesApi().then(setRedes).catch(() => setRedes([]));
    autosystemService.listarRedes().then(rs => setRedesAs((rs || []).filter(r => r.ativo !== false))).catch(() => setRedesAs([]));
  }, []);

  const nomeRede = useMemo(() => {
    const m = new Map();
    redes.forEach(r => m.set(`wp:${r.id}`, r.nome));
    redesAs.forEach(r => m.set(`as:${r.id}`, r.nome));
    return m;
  }, [redes, redesAs]);
  const chaveRedeDe = (c) => (c?.as_rede_id ? `as:${c.as_rede_id}` : c?.chave_api_id ? `wp:${c.chave_api_id}` : '');

  const redeSel = useMemo(() => {
    if (!filtroRede) return null;
    const ehAs = filtroRede.startsWith('as:');
    const id = filtroRede.slice(3);
    return { ehAs, id, chaveApiId: ehAs ? null : id, asRedeId: ehAs ? id : null };
  }, [filtroRede]);

  const carregarSituacoes = useCallback(async () => {
    try { setSituacoes(await nfService.listarSituacaoSync()); } catch { setSituacoes([]); }
  }, []);
  useEffect(() => { carregarSituacoes(); }, [carregarSituacoes]);

  const situacaoSync = useMemo(() => {
    if (!redeSel) return null;
    return situacoes.find(s => (redeSel.ehAs ? s.as_rede_id : s.chave_api_id) === redeSel.id) || null;
  }, [situacoes, redeSel]);

  useEffect(() => {
    setAvisoSync(null); setVerSemEmpresa(false); setRegras(null);
    if (redeSel) nfService.obterRegras(redeSel).then(setRegras).catch(() => setRegras(null));
  }, [redeSel]);

  // silencioso (tempo real): sem spinner.
  const carregar = useCallback(async ({ silencioso = false } = {}) => {
    if (!silencioso) { setLoading(true); setError(null); }
    try {
      if (redeSel) {
        const todos = await clientesService.listarClientes().catch(() => []);
        const col = redeSel.ehAs ? 'as_rede_id' : 'chave_api_id';
        setEmpresasRede((todos || []).filter(c => c[col] === redeSel.id)
          .map(c => ({ id: c.id, nome: c.nome, cnpj: c.cnpj, chave_api_id: c.chave_api_id, as_rede_id: c.as_rede_id })));
      } else {
        setEmpresasRede([]);
      }
      const lista = await nfService.listarParaAdmin({
        chaveApiId: redeSel?.chaveApiId || null,
        asRedeId: redeSel?.asRedeId || null,
        dataDe, dataAte,
      });
      setNotas(lista);
    } catch (err) {
      if (!silencioso) setError(err.message || 'Falha ao carregar');
    } finally { if (!silencioso) setLoading(false); }
  }, [dataDe, dataAte, redeSel]);

  useEffect(() => { carregar(); }, [carregar]);

  const recarregarSilencioso = useCallback(() => {
    carregar({ silencioso: true });
    carregarSituacoes();
  }, [carregar, carregarSituacoes]);
  useAtualizacaoAutomatica({
    canal: `nf-admin-${filtroRede || 'todas'}`,
    tabelas: [
      { table: 'nf_manifestacao' }, { table: 'nf_manifestacao_produto' }, { table: 'nf_manifestacao_arquivo' },
      { table: 'nf_manifestacao_sync_rede' },
    ],
    recarregar: recarregarSilencioso,
  });

  const sincronizarRede = async (rede) => {
    const id = rede.chaveApiId || rede.asRedeId;
    setSincronizando(id);
    setAvisoSync(null);
    try {
      const r = await nfService.sincronizar(rede);
      setAvisoSync({ tipo: 'ok', texto: r.mensagem || 'Sincronizado' });
      await Promise.all([carregar({ silencioso: true }), carregarSituacoes()]);
    } catch (err) {
      setAvisoSync({ tipo: 'erro', texto: err.message || 'Falha ao sincronizar' });
      carregarSituacoes();
    } finally { setSincronizando(null); }
  };

  const alternarAutomatico = async () => {
    if (!redeSel) return;
    try {
      await nfService.definirSyncAutomatico({ ...redeSel, ligado: !situacaoSync?.automatico });
      await carregarSituacoes();
    } catch (err) {
      setAvisoSync({ tipo: 'erro', texto: err.message || 'Falha ao alterar a sincronização automática' });
    }
  };

  const alternarRegra = async (campo) => {
    if (!redeSel || !regras) return;
    const nova = { ...regras, [campo]: !regras[campo] };
    setSalvandoRegras(true);
    try {
      await nfService.salvarRegras({
        ...redeSel,
        travarItensIncompletos: nova.travar_itens_incompletos,
        exigirProdutoErp: nova.exigir_produto_erp,
        conferenciaXml: nova.conferencia_xml,
        cienciaAutomatica: nova.ciencia_automatica,
      });
      setRegras(await nfService.obterRegras(redeSel));
    } catch (err) {
      setAvisoSync({ tipo: 'erro', texto: err.message || 'Falha ao salvar as regras' });
    } finally { setSalvandoRegras(false); }
  };

  const semEmpresa = Array.isArray(situacaoSync?.nao_atribuidas) ? situacaoSync.nao_atribuidas : [];

  // Resumo de todas as redes (sem rede escolhida).
  const resumoRedes = useMemo(() => {
    const lista = situacoes.map(s => {
      const chave = s.as_rede_id ? `as:${s.as_rede_id}` : `wp:${s.chave_api_id}`;
      return { ...s, chave, nome: nomeRede.get(chave) || '(rede)', rede: s.as_rede_id ? { asRedeId: s.as_rede_id } : { chaveApiId: s.chave_api_id } };
    }).sort((a, b) => a.nome.localeCompare(b.nome));
    const ultimas = lista.map(s => s.ultimo_sync_em).filter(Boolean).sort();
    return {
      lista,
      automaticas: lista.filter(s => s.automatico).length,
      comFalha: lista.filter(s => s.ultimo_ok === false).length,
      semEmpresa: lista.reduce((t, s) => t + (Array.isArray(s.nao_atribuidas) ? s.nao_atribuidas.length : 0), 0),
      ultima: ultimas[ultimas.length - 1] || null,
    };
  }, [situacoes, nomeRede]);

  // Aba de cada nota (+ a aba de conferência "Sem entrada no ERP").
  const contagens = useMemo(() => {
    const c = Object.fromEntries(TABS.map(t => [t.key, 0]));
    notas.forEach(n => {
      const a = abaDaNota(n);
      if (a === 'cobrar' && Number(n.situacao_manifestacao) !== 0) return;
      if (a) c[a]++;
      if (lancadaSemEntradaNoErp(n)) c.sem_erp++;
    });
    return c;
  }, [notas]);

  const tabAtual = TABS.find(t => t.key === tab);
  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return notas
      .filter(n => (tab === 'sem_erp' ? lancadaSemEntradaNoErp(n) : abaDaNota(n) === tab))
      .filter(n => {
        // Na aba "Para cobrar" só interessa quem ainda não fez manifestação.
        if (tab === 'cobrar') return Number(n.situacao_manifestacao) === 0;
        if (filtroSituacao === 'todas') return true;
        return String(n.situacao_manifestacao ?? '') === filtroSituacao;
      })
      .filter(n => {
        if (!q) return true;
        return [
          n.razao_social_fornecedor, n.cnpj_fornecedor, n.chave_documento,
          n.cliente?.nome, n.cliente?.cnpj, nomeRede.get(chaveRedeDe(n.cliente)), n.lancamento_iniciado_por_nome,
          numeroNotaDaChave(n.chave_documento),
        ].some(v => String(v ?? '').toLowerCase().includes(q));
      });
  }, [notas, tab, busca, filtroSituacao, nomeRede]);

  const totalValor = filtradas.reduce((s, n) => s + Number(n.valor || 0), 0);

  // Árvore por empresa (com a rede no rótulo quando a fila é de todas as redes).
  // Rede escolhida: semeia com todas as empresas dela (aparecem mesmo sem nota).
  const grupos = useMemo(() => {
    const porEmpresa = new Map();
    for (const e of empresasRede) porEmpresa.set(e.id, { empresa: e, notas: [] });
    for (const n of filtradas) {
      const key = n.cliente?.id || n.cliente_id;
      if (!porEmpresa.has(key)) porEmpresa.set(key, { empresa: { id: key, ...n.cliente }, notas: [] });
      porEmpresa.get(key).notas.push(n);
    }
    return [...porEmpresa.values()]
      .map(g => ({
        ...g,
        rede: nomeRede.get(chaveRedeDe(g.empresa)) || '',
        total: g.notas.reduce((s, n) => s + Number(n.valor || 0), 0),
        notas: g.notas.sort((a, b) => String(b[tabAtual.campoTs] || '').localeCompare(String(a[tabAtual.campoTs] || ''))),
      }))
      .sort((a, b) => a.rede.localeCompare(b.rede) || (a.empresa.nome || '').localeCompare(b.empresa.nome || ''));
  }, [empresasRede, filtradas, nomeRede, tabAtual]);

  const todosAbertos = grupos.length > 0 && grupos.every(g => expandidos.has(g.empresa.id));
  const alternarTodos = () => setExpandidos(todosAbertos ? new Set() : new Set(grupos.map(g => g.empresa.id)));

  // ─── Exportação ──────────────────────────────────────────
  const linhasExport = () => grupos.flatMap(g => g.notas.map(n => linhaExportacao(n, {
    numero: numeroNotaDaChave(n.chave_documento), serie: serieDaChave(n.chave_documento), rede: g.rede,
  })));
  const nomeArquivo = (ext) => `manifestacao-${tab}-${hojeStr()}.${ext}`;

  const exportarCsv = () => {
    baixarArquivo('﻿' + paraCsv(linhasExport(), COLUNAS_EXPORT), nomeArquivo('csv'), 'text/csv;charset=utf-8');
  };

  const exportarPdf = async () => {
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const linhas = linhasExport();
    doc.setFontSize(13);
    doc.text(`Manifestação de Notas — ${tabAtual.label}`, 40, 36);
    doc.setFontSize(9);
    doc.text(`${redeSel ? nomeRede.get(filtroRede) : 'Todas as redes'} · ${linhas.length} nota(s) · ${formatCurrency(totalValor)} · gerado em ${fmtDataHora(new Date().toISOString())}`, 40, 52);
    autoTable(doc, {
      startY: 62,
      styles: { fontSize: 7.5, cellPadding: 3 },
      headStyles: { fillColor: [30, 64, 175] },
      head: [['Rede', 'Empresa', 'Fornecedor', 'Nº NF', 'Emissão', 'Valor', 'Lançando']],
      body: linhas.map(l => [l.rede, l.empresa, l.fornecedor, l.numero, l.emissao, formatCurrency(l.valor), l.lancando]),
      columnStyles: { 5: { halign: 'right' } },
    });
    doc.save(nomeArquivo('pdf'));
  };

  const inputCls = 'h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-xs focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40';
  const btnCls = 'inline-flex items-center gap-2 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04] transition-colors disabled:opacity-50 min-w-[44px] justify-center';

  return (
    <div>
      <PageHeader title="Manifestação de Notas" description="Notas a manifestar de todas as redes — cobrança, lançamento e conferência com o ERP">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider flex items-center gap-1 whitespace-nowrap"
            title="Vale para lançadas e devolvidas; as notas em aberto aparecem de qualquer data">
            <CalendarRange className="h-3 w-3" /> Emissão
          </span>
          <input type="date" value={dataDe} onChange={e => setDataDe(e.target.value)} className={inputCls} />
          <span className="text-[10px] text-gray-400">e</span>
          <input type="date" value={dataAte} onChange={e => setDataAte(e.target.value)} className={inputCls} />
          <select value={filtroRede} onChange={e => setFiltroRede(e.target.value)} className={`${inputCls} min-w-[200px]`}>
            <option value="">Todas as redes</option>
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
        <button onClick={() => carregar()} disabled={loading} aria-label="Atualizar" className={btnCls}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Atualizar</span>
        </button>
        <button onClick={() => setVerCertificados(true)} aria-label="Certificados digitais" className={btnCls} title="Certificados digitais A1 das empresas (SEFAZ)">
          <KeyRound className="h-4 w-4" /><span className="hidden sm:inline">Certificados A1</span>
        </button>
        <button onClick={exportarCsv} disabled={!filtradas.length} aria-label="Exportar CSV" className={btnCls} title="Exportar a aba em CSV (Excel)">
          <FileDown className="h-4 w-4" /><span className="hidden sm:inline">CSV</span>
        </button>
        <button onClick={exportarPdf} disabled={!filtradas.length} aria-label="Exportar PDF" className={btnCls} title="Exportar a aba em PDF">
          <FileDown className="h-4 w-4" /><span className="hidden sm:inline">PDF</span>
        </button>
      </PageHeader>

      {/* Sincronização: de uma rede (com regras) ou resumo de todas */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-white/10 mb-4 px-4 py-3">
        {redeSel ? (
          <>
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
              <button onClick={() => sincronizarRede(redeSel)} disabled={!!sincronizando}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 text-white px-3 py-1.5 text-[12px] font-semibold hover:bg-blue-700 disabled:opacity-50">
                <RefreshCw className={`h-3.5 w-3.5 ${sincronizando ? 'animate-spin' : ''}`} />
                {sincronizando ? 'Sincronizando…' : 'Sincronizar agora'}
              </button>
            </div>

            {regras && (
              <div className="mt-2 pt-2 border-t border-gray-100 dark:border-white/10 flex items-center gap-x-5 gap-y-1.5 flex-wrap text-[12px] text-gray-600 dark:text-gray-300">
                <span className="inline-flex items-center gap-1.5 font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider text-[10px]">
                  <ShieldCheck className="h-3.5 w-3.5" /> Regras da rede
                </span>
                <label className="inline-flex items-center gap-2 cursor-pointer select-none"
                  title="O cliente informa quantos itens a nota tem e só envia com todos conferidos">
                  <input type="checkbox" checked={!!regras.travar_itens_incompletos} disabled={salvandoRegras}
                    onChange={() => alternarRegra('travar_itens_incompletos')}
                    className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                  Só enviar com todos os itens conferidos
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer select-none"
                  title="Item de estoque precisa do código do ERP; o que não está no catálogo vai como Produto novo">
                  <input type="checkbox" checked={!!regras.exigir_produto_erp} disabled={salvandoRegras}
                    onChange={() => alternarRegra('exigir_produto_erp')}
                    className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                  Só produto do catálogo do ERP
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer select-none"
                  title="O cliente confere pela lista de itens do XML (sem ver a quantidade) e só envia com tudo conferido ou marcado como Não veio">
                  <input type="checkbox" checked={!!regras.conferencia_xml} disabled={salvandoRegras}
                    onChange={() => alternarRegra('conferencia_xml')}
                    className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                  Conferência pelo XML
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer select-none"
                  title="Depois de cada sincronização, dá a Ciência da Operação na SEFAZ das notas novas (até 10 dias), se a CCI tiver o certificado A1 da empresa">
                  <input type="checkbox" checked={!!regras.ciencia_automatica} disabled={salvandoRegras}
                    onChange={() => alternarRegra('ciencia_automatica')}
                    className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                  Ciência automática na SEFAZ
                </label>
                <button onClick={() => setVerCombustivel(true)}
                  className="inline-flex items-center gap-1.5 text-blue-700 dark:text-blue-300 hover:underline"
                  title="Distribuidoras de combustível da rede: as notas delas têm prazo de manifestação de 20/35 dias">
                  <Fuel className="h-3.5 w-3.5" /> Fornecedores de combustível
                </button>
                {regras.atualizado_por_nome && (
                  <span className="text-[11px] text-gray-400">alterado por {regras.atualizado_por_nome} em {fmtDataHora(regras.atualizado_em)}</span>
                )}
              </div>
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
          </>
        ) : (
          <>
            <button onClick={() => setVerRedes(v => !v)} className="w-full flex items-center gap-3 flex-wrap text-[12.5px] text-left">
              <CloudDownload className="h-4 w-4 text-blue-500 flex-shrink-0" />
              <span className="flex-1 min-w-[220px] text-gray-700 dark:text-gray-300">
                Sincronização: <strong>{resumoRedes.automaticas}</strong> rede(s) automática(s)
                {resumoRedes.ultima && <> · última às <strong>{fmtDataHora(resumoRedes.ultima)}</strong></>}
                {resumoRedes.comFalha > 0 && <span className="text-rose-600 dark:text-rose-400"> · {resumoRedes.comFalha} com falha</span>}
                {resumoRedes.semEmpresa > 0 && <span className="text-amber-700 dark:text-amber-400"> · {resumoRedes.semEmpresa} nota(s) sem empresa</span>}
              </span>
              <span className="text-[11px] text-blue-600 dark:text-blue-400 inline-flex items-center gap-1">
                {verRedes ? 'Ocultar redes' : 'Ver redes'} {verRedes ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </span>
            </button>
            {verRedes && (
              <table className="mt-2 w-full text-[12px]">
                <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                  {resumoRedes.lista.map(s => (
                    <tr key={s.id}>
                      <td className="py-1.5 pr-3">
                        <button onClick={() => setFiltroRede(s.chave)} className="font-medium text-gray-800 dark:text-gray-200 hover:text-blue-600">{s.nome}</button>
                        {!s.automatico && <span className="ml-2 text-[10.5px] text-gray-400">manual</span>}
                      </td>
                      <td className="py-1.5 pr-3 font-mono text-gray-600 dark:text-gray-400 whitespace-nowrap">{fmtDataHora(s.ultimo_sync_em)}</td>
                      <td className={`py-1.5 pr-3 ${s.ultimo_ok === false ? 'text-rose-600 dark:text-rose-400' : 'text-gray-500 dark:text-gray-400'}`}>
                        {s.ultimo_ok === false ? 'falhou: ' : ''}{s.mensagem || (s.ultimo_sync_em ? '' : 'ainda não sincronizada')}
                      </td>
                      <td className="py-1.5 text-right">
                        <button onClick={() => sincronizarRede(s.rede)} disabled={!!sincronizando}
                          className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold disabled:opacity-50">
                          <RefreshCw className={`h-3 w-3 ${sincronizando === (s.chave_api_id || s.as_rede_id) ? 'animate-spin' : ''}`} /> Sincronizar
                        </button>
                      </td>
                    </tr>
                  ))}
                  {resumoRedes.lista.length === 0 && (
                    <tr><td className="py-2 text-gray-500">Nenhuma rede sincronizada ainda. Escolha uma rede para sincronizar e ligar a automática.</td></tr>
                  )}
                </tbody>
              </table>
            )}
          </>
        )}
        {avisoSync && (
          <p className={`mt-2 text-[12px] ${avisoSync.tipo === 'erro' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {avisoSync.texto}
          </p>
        )}
      </div>

      {/* Abas */}
      <AbasPagina rotulo="Situação das notas" ativa={tab} onTrocar={setTab}
        abas={TABS.map(t => ({ id: t.key, rotulo: t.label, titulo: t.dica, contador: contagens[t.key] }))}>
        {/* Busca + filtro de situação NFe */}
        <FiltrosFlutuantes className="mb-4" ativos={(busca.trim() ? 1 : 0) + (tab !== 'cobrar' && filtroSituacao !== 'todas' ? 1 : 0)}>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input type="text" value={busca} onChange={e => setBusca(e.target.value)}
              placeholder="Buscar por rede, empresa, fornecedor, CNPJ, nº da nota, chave ou quem está lançando..."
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
        </FiltrosFlutuantes>

        {error && (
          <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 rounded-xl p-4 mb-4 text-sm text-red-800 dark:text-red-300 flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
            <p>{error}</p>
          </div>
        )}

        {loading ? (
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-white/10 p-12 flex items-center justify-center gap-3 text-gray-500">
            <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
            <span className="text-sm">Carregando...</span>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200/60 dark:border-white/10 shadow-sm overflow-hidden">
            {grupos.length > 0 && (
              <div className="flex justify-end px-3 pt-2">
                <button onClick={alternarTodos} className="text-[11.5px] font-medium text-blue-600 dark:text-blue-400 hover:underline">
                  {todosAbertos ? 'Recolher todas' : 'Expandir todas'}
                </button>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[1000px]">
                <thead className="bg-gray-50/80 dark:bg-white/[0.03] border-b border-gray-100 dark:border-white/10">
                  <tr className="text-left text-[10px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    <th className="px-4 py-2.5">{tabAtual.ts}</th>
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
                {grupos.length === 0 && (
                  <tbody>
                    <tr><td colSpan={9} className="px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">Nenhuma nota nesta aba.</td></tr>
                  </tbody>
                )}
                {grupos.map(g => {
                  const expandido = expandidos.has(g.empresa.id);
                  return (
                    <tbody key={g.empresa.id} className="divide-y divide-gray-100 dark:divide-white/10 border-b border-gray-100 dark:border-white/10">
                      <tr onClick={() => toggleEmpresa(g.empresa.id)}
                        className="bg-gray-50/70 dark:bg-white/[0.04] hover:bg-gray-100/70 dark:hover:bg-white/[0.06] cursor-pointer transition-colors">
                        <td colSpan={9} className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            {expandido ? <ChevronDown className="h-4 w-4 text-gray-400 flex-shrink-0" /> : <ChevronRight className="h-4 w-4 text-gray-400 flex-shrink-0" />}
                            <Building2 className="h-4 w-4 text-blue-500 dark:text-blue-400 flex-shrink-0" />
                            {!redeSel && g.rede && <span className="text-[11px] text-gray-500 dark:text-gray-400 truncate max-w-[180px]">{g.rede} ›</span>}
                            <span className="text-[13px] font-semibold text-gray-900 dark:text-gray-100 truncate max-w-[280px]" title={g.empresa.nome}>{g.empresa.nome || '—'}</span>
                            {g.empresa.cnpj && <span className="text-[10.5px] text-gray-400 dark:text-gray-500 font-mono hidden sm:inline">{g.empresa.cnpj}</span>}
                            <span className="ml-auto flex items-center gap-3 text-[11px] text-gray-500 dark:text-gray-400">
                              <span>{g.notas.length} {g.notas.length === 1 ? 'nota' : 'notas'}</span>
                              <span className="font-mono tabular-nums font-semibold text-gray-700 dark:text-gray-300">{formatCurrency(g.total)}</span>
                            </span>
                          </div>
                        </td>
                      </tr>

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
                            {fmtDataHora(n[tabAtual.campoTs])}
                            {n.status_portal === 'lancada' && n.lancada_origem === 'erp' && (
                              <span className="block font-sans text-[10px] text-emerald-700 dark:text-emerald-400"
                                title="A sincronização encontrou a entrada desta nota no ERP">
                                pelo ERP · {CONFERENCIA_CURTA[n.lancada_conferencia] || '—'}
                              </span>
                            )}
                            {n.status_portal === 'enviada' && n.lancamento_iniciado_por_nome && (
                              <span className="flex items-center gap-1 font-sans text-[10px] text-indigo-700 dark:text-indigo-300">
                                <UserCheck className="h-3 w-3" /> {n.lancamento_iniciado_por_nome}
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
                          <td className="px-3 py-3 text-center font-mono tabular-nums text-[12px] text-gray-700 dark:text-gray-300">
                            {n.qtdProdutos}
                            {n.itens_informados != null && <span className="text-gray-400">/{n.itens_informados}</span>}
                          </td>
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
      </AbasPagina>

      <ModalCertificados open={verCertificados} onClose={() => setVerCertificados(false)} podeIncluir={ehN2ouN3} podeRemover={ehN3} onToast={setToast} />
      {redeSel && (
        <ModalFornecedoresCombustivel open={verCombustivel} onClose={() => setVerCombustivel(false)} onToast={setToast}
          rede={{ chaveApiId: redeSel.chaveApiId || null, asRedeId: redeSel.asRedeId || null }} />
      )}
      {toast && <Toast tipo={toast.tipo} mensagem={toast.mensagem} onClose={() => setToast(null)} />}
    </div>
  );
}
