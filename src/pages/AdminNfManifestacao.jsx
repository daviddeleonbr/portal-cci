// Admin CCI — fila de notas a manifestar das redes sob responsabilidade de quem usa.
//
// Cartões-número escolhem a etapa (A lançar, Prazo acabando, Em lançamento, Devolvidas,
// Para cobrar, Sem entrada no ERP, Lançadas); à esquerda, o que falta em cada empresa,
// por rede; à direita, as notas da etapa, da mais antiga para a mais nova, com o tempo
// limite de manifestação de cada uma. Regras em utils/nfFilaCci.
// As notas chegam pela sincronização NO SERVIDOR (Edge nf-manifestacao-sync + pg_cron de
// hora em hora). As em aberto vêm de qualquer data; o período vale só para as lançadas.
// Carrega tudo o que o admin pode ver (RLS) e filtra a rede aqui: trocar é instantâneo.

import { useState, useEffect, useMemo, useCallback } from 'react';
import { AlertCircle, AlertTriangle, ArrowDownUp, Building2, CalendarRange, CloudDownload, Loader2, RefreshCw, Search, X } from 'lucide-react';
import Toast from '../components/ui/Toast';
import PageHeader from '../components/ui/PageHeader';
import FiltrosFlutuantes from '../components/ui/FiltrosFlutuantes';
import FilaCartoes from '../components/nf/FilaCartoes';
import FilaEmpresas from '../components/nf/FilaEmpresas';
import FilaNotas from '../components/nf/FilaNotas';
import PainelSincronizacaoNf from '../components/nf/PainelSincronizacaoNf';
import { BTN_TOPO, MenuExportar, MenuRedes } from '../components/nf/FilaMenus';
import * as nfService from '../services/notaManifestacaoService';
import * as mapService from '../services/mapeamentoService';
import * as autosystemService from '../services/autosystemService';
import * as clientesService from '../services/clientesService';
import { linhaExportacao, paraCsv } from '../utils/nfManifestacao';
import {
  chaveRedeDe, conjuntoCombustivel, esperaDesde, hojeBR, notaNaFila, ordenarNotas, prazoDaNota, resumoFila, resumoPorRede,
} from '../utils/nfFilaCci';
import { formatCurrency } from '../utils/format';
import { numeroNotaDaChave, serieDaChave } from '../utils/nfe';
import { useAdminSession } from '../hooks/useAuth';
import { useAtualizacaoAutomatica } from '../hooks/useAtualizacaoAutomatica';

const inicioMesAtual = () => `${hojeBR().slice(0, 7)}-01`;
const diaMes = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '…');

// campoTs: de onde conta a espera. cobraCci: a espera depende da CCI (pinta de amarelo/vermelho).
const FILAS = {
  aguardando:    { rotulo: 'A lançar',           ts: 'Enviada em',       campoTs: 'enviada_em', cobraCci: true, vazio: 'Nada a lançar' },
  prazo:         { rotulo: 'Prazo acabando',     ts: 'Emissão',          campoTs: 'data_emissao', ordem: 'prazo', vazio: 'Nenhuma nota com o prazo acabando',
    dica: 'Notas sem manifestação cujo prazo legal termina em até 5 dias' },
  vencidas:      { rotulo: 'Prazo vencido',      ts: 'Emissão',          campoTs: 'data_emissao', ordem: 'prazo', vazio: 'Nenhuma nota com o prazo vencido' },
  em_lancamento: { rotulo: 'Em lançamento',      ts: 'Lançamento desde', campoTs: 'lancamento_iniciado_em', cobraCci: true, vazio: 'Ninguém está lançando' },
  devolvida:     { rotulo: 'Devolvidas',         ts: 'Devolvida em',     campoTs: 'devolvida_em', vazio: 'Nenhuma nota devolvida' },
  cobrar:        { rotulo: 'Para cobrar',        ts: 'No portal desde',  campoTs: 'created_at', vazio: 'Nenhuma nota para cobrar' },
  sem_erp:       { rotulo: 'Sem entrada no ERP', ts: 'Lançada em',       campoTs: 'lancada_em', ordem: 'recentes', mostrarData: true, periodo: true, vazio: 'Nada a conferir',
    dica: 'Marcadas como lançadas pela CCI, mas a sincronização não achou a entrada no ERP' },
  lancada:       { rotulo: 'Lançadas',           ts: 'Lançada em',       campoTs: 'lancada_em', ordem: 'recentes', mostrarData: true, periodo: true, vazio: 'Nenhuma nota lançada no período' },
};
const CARTOES = ['aguardando', 'prazo', 'em_lancamento', 'devolvida', 'cobrar', 'sem_erp', 'lancada'];

const COLUNAS_EXPORT = [
  { campo: 'rede', titulo: 'Rede' }, { campo: 'empresa', titulo: 'Empresa' },
  { campo: 'fornecedor', titulo: 'Fornecedor' }, { campo: 'cnpj_fornecedor', titulo: 'CNPJ fornecedor' },
  { campo: 'numero', titulo: 'Nº NF' }, { campo: 'serie', titulo: 'Série' }, { campo: 'emissao', titulo: 'Emissão' },
  { campo: 'prazo', titulo: 'Manifestar até' },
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

// Preferências no navegador (localStorage: por usuário; sessionStorage: volta da nota aberta).
function ler(armazem, chave, padrao) {
  try { return JSON.parse(armazem.getItem(chave)) ?? padrao; } catch { return padrao; }
}
function gravar(armazem, chave, valor) {
  try { armazem.setItem(chave, JSON.stringify(valor)); } catch { /* sem espaço ou bloqueado */ }
}
const CHAVE_VISTA = 'cci_nf_fila_vista';

export default function AdminNfManifestacao() {
  const usuarioId = useAdminSession()?.usuario?.id || '';
  const chaveMinhas = `cci_nf_minhas_redes_${usuarioId}`;
  const [vistaInicial] = useState(() => {
    const v = ler(sessionStorage, CHAVE_VISTA, null);
    return v?.usuarioId === usuarioId ? v : {};
  });

  const [notas, setNotas] = useState([]);
  const [empresas, setEmpresas] = useState([]);
  const [redes, setRedes] = useState([]);              // [{ chave: 'wp:<id>'|'as:<id>', nome }]
  const [combustiveis, setCombustiveis] = useState(null); // Set de conjuntoCombustivel
  const [situacoes, setSituacoes] = useState([]);      // nf_manifestacao_sync_rede de todas as redes
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [agora, setAgora] = useState(() => Date.now());

  const [fila, setFila] = useState(FILAS[vistaInicial.fila] ? vistaInicial.fila : 'aguardando');
  const [minhas, setMinhas] = useState(() => ler(localStorage, chaveMinhas, []));
  const [escopo, setEscopo] = useState(vistaInicial.escopo ?? (minhas.length ? 'minhas' : '')); // '' | 'minhas' | chave da rede
  const [empresaId, setEmpresaId] = useState(vistaInicial.empresaId || null);
  const [soPendencia, setSoPendencia] = useState(() => ler(localStorage, 'cci_nf_so_pendencia', false));
  const [busca, setBusca] = useState('');
  const [filtroSituacao, setFiltroSituacao] = useState('todas'); // 'todas' | '0' | '1'
  const [ordemEscolhida, setOrdemEscolhida] = useState(null);    // null = a da fila
  const [dataDe, setDataDe] = useState(inicioMesAtual);
  const [dataAte, setDataAte] = useState(() => hojeBR());
  const [verSync, setVerSync] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => { gravar(sessionStorage, CHAVE_VISTA, { usuarioId, fila, escopo, empresaId }); }, [usuarioId, fila, escopo, empresaId]);
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const carregarCombustiveis = useCallback(() =>
    nfService.listarCombustivelTodasRedes().then(l => setCombustiveis(conjuntoCombustivel(l))), []);
  const carregarSituacoes = useCallback(() =>
    nfService.listarSituacaoSync().then(setSituacoes).catch(() => setSituacoes([])), []);

  useEffect(() => {
    Promise.all([
      mapService.listarChavesApi().catch(() => []),
      autosystemService.listarRedes().catch(() => []),
    ]).then(([wp, as]) => setRedes([
      ...(wp || []).map(r => ({ chave: `wp:${r.id}`, nome: r.nome })),
      ...(as || []).filter(r => r.ativo !== false).map(r => ({ chave: `as:${r.id}`, nome: r.nome })),
    ].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))));
    clientesService.listarClientes().then(l => setEmpresas((l || []).filter(c => c.status !== 'inativo'))).catch(() => setEmpresas([]));
    carregarCombustiveis().catch(() => setToast({ tipo: 'error', mensagem: 'Não deu para ler os fornecedores de combustível: o prazo das notas não está sendo mostrado.' }));
    carregarSituacoes();
  }, [carregarCombustiveis, carregarSituacoes]);

  // silencioso (tempo real): sem spinner.
  const carregar = useCallback(async ({ silencioso = false } = {}) => {
    if (!silencioso) { setLoading(true); setError(null); }
    try {
      setNotas(await nfService.listarParaAdmin({ dataDe, dataAte }));
      setAgora(Date.now());
      setError(null);
    } catch (err) {
      if (!silencioso) setError(err.message || 'Falha ao carregar');
    } finally { if (!silencioso) setLoading(false); }
  }, [dataDe, dataAte]);
  useEffect(() => { carregar(); }, [carregar]);

  const recarregarSilencioso = useCallback(() => {
    carregar({ silencioso: true });
    carregarSituacoes();
  }, [carregar, carregarSituacoes]);
  useAtualizacaoAutomatica({
    canal: 'nf-admin-todas',
    tabelas: [
      { table: 'nf_manifestacao' }, { table: 'nf_manifestacao_produto' }, { table: 'nf_manifestacao_arquivo' },
      { table: 'nf_manifestacao_sync_rede' },
    ],
    recarregar: recarregarSilencioso,
  });

  // ─── Escopo de redes ─────────────────────────────────────
  const nomeRede = useMemo(() => new Map(redes.map(r => [r.chave, r.nome])), [redes]);
  const noEscopo = useCallback((chave) => (escopo === '' ? true : escopo === 'minhas' ? minhas.includes(chave) : chave === escopo), [escopo, minhas]);
  const redeSel = useMemo(() => {
    if (!escopo || escopo === 'minhas') return null;
    const ehAs = escopo.startsWith('as:');
    const id = escopo.slice(3);
    return { ehAs, id, chaveApiId: ehAs ? null : id, asRedeId: ehAs ? id : null };
  }, [escopo]);
  const trocarEscopo = (e) => { setEscopo(e); setEmpresaId(null); };
  const trocarMinhas = (lista) => {
    setMinhas(lista);
    gravar(localStorage, chaveMinhas, lista);
    if (!lista.length && escopo === 'minhas') trocarEscopo('');
  };
  const trocarFila = (f) => { setFila(f); setOrdemEscolhida(null); };

  // ─── Notas do escopo, com o prazo de cada uma ────────────
  const hoje = hojeBR(agora);
  // Sem a lista de combustível não dá para saber o prazo: melhor não mostrar do que mostrar 90 dias errado.
  const notasEscopo = useMemo(() => notas.filter(n => noEscopo(chaveRedeDe(n.cliente)))
    .map(n => ({ ...n, prazoInfo: combustiveis ? prazoDaNota(n, combustiveis, hoje) : null })), [notas, noEscopo, combustiveis, hoje]);
  const resumo = useMemo(() => resumoFila(notasEscopo, usuarioId), [notasEscopo, usuarioId]);

  // Empresas das redes que usam a manifestação (já sincronizadas), mesmo sem nota.
  const porRede = useMemo(() => {
    const usam = new Set(situacoes.map(chaveRedeDe));
    const lista = empresas.filter(c => { const k = chaveRedeDe(c); return k && noEscopo(k) && (usam.has(k) || k === escopo); });
    return resumoPorRede(notasEscopo, lista, nomeRede);
  }, [notasEscopo, empresas, situacoes, nomeRede, noEscopo, escopo]);
  const totalEmpresas = porRede.reduce((s, r) => s + r.empresas.length, 0);
  const empresaSel = useMemo(() => porRede.flatMap(r => r.empresas).find(e => e.id === empresaId) || null, [porRede, empresaId]);

  // ─── Lista da fila ───────────────────────────────────────
  const cfg = FILAS[fila];
  const ordem = ordemEscolhida || cfg.ordem || 'antigas';
  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const qDigitos = /^[\d.\s/-]+$/.test(q) ? q.replace(/\D/g, '') : '';
    const lista = notasEscopo.filter(n => {
      if (!notaNaFila(n, fila) || (empresaSel && (n.cliente?.id || n.cliente_id) !== empresaSel.id)) return false;
      if (fila !== 'cobrar' && filtroSituacao !== 'todas' && String(n.situacao_manifestacao ?? '') !== filtroSituacao) return false;
      if (!q) return true;
      const numero = String(numeroNotaDaChave(n.chave_documento) ?? '');
      return [
        n.razao_social_fornecedor, n.cnpj_fornecedor, n.chave_documento, n.cliente?.nome, n.cliente?.cnpj,
        nomeRede.get(chaveRedeDe(n.cliente)), n.lancamento_iniciado_por_nome, numero,
      ].some(v => String(v ?? '').toLowerCase().includes(q)) || (!!qDigitos && numero.includes(qDigitos));
    });
    return ordenarNotas(lista, ordem, cfg.campoTs);
  }, [notasEscopo, fila, cfg, empresaSel, filtroSituacao, busca, nomeRede, ordem]);
  const totalValor = filtradas.reduce((s, n) => s + Number(n.valor || 0), 0);

  // ─── Sincronização (das redes do escopo) ─────────────────
  const resumoSync = useMemo(() => {
    const lista = situacoes.map(s => {
      const chave = chaveRedeDe(s);
      return { ...s, chave, nome: nomeRede.get(chave) || '(rede)', rede: s.as_rede_id ? { asRedeId: s.as_rede_id } : { chaveApiId: s.chave_api_id } };
    }).filter(s => noEscopo(s.chave)).sort((a, b) => a.nome.localeCompare(b.nome));
    const ultimas = lista.map(s => s.ultimo_sync_em).filter(Boolean).sort();
    return {
      lista,
      automaticas: lista.filter(s => s.automatico).length,
      comFalha: lista.filter(s => s.ultimo_ok === false).length,
      semEmpresa: lista.reduce((t, s) => t + (Array.isArray(s.nao_atribuidas) ? s.nao_atribuidas.length : 0), 0),
      ultima: ultimas[ultimas.length - 1] || null,
    };
  }, [situacoes, nomeRede, noEscopo]);
  const situacaoSync = redeSel ? situacoes.find(s => chaveRedeDe(s) === escopo) || null : null;
  const botaoSync = resumoSync.comFalha > 0
    ? { texto: `${resumoSync.comFalha} ${resumoSync.comFalha === 1 ? 'rede' : 'redes'} com falha na sincronização`, cls: 'inline-flex items-center gap-2 h-10 rounded-lg border px-3 text-[13px] font-medium border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300' }
    : resumoSync.semEmpresa > 0
      ? { texto: `${resumoSync.semEmpresa} ${resumoSync.semEmpresa === 1 ? 'nota' : 'notas'} sem empresa`, cls: 'inline-flex items-center gap-2 h-10 rounded-lg border px-3 text-[13px] font-medium border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300' }
      : { texto: 'Sincronização', cls: BTN_TOPO };

  // ─── Exportação ──────────────────────────────────────────
  const linhasExport = () => filtradas.map(n => ({
    ...linhaExportacao(n, {
      numero: numeroNotaDaChave(n.chave_documento), serie: serieDaChave(n.chave_documento), rede: nomeRede.get(chaveRedeDe(n.cliente)) || '',
    }),
    prazo: n.prazoInfo ? n.prazoInfo.prazo.split('-').reverse().join('/') : '',
  }));
  const nomeArquivo = (ext) => `manifestacao-${fila}-${hoje}.${ext}`;
  const exportarCsv = () => {
    baixarArquivo('\uFEFF' + paraCsv(linhasExport(), COLUNAS_EXPORT), nomeArquivo('csv'), 'text/csv;charset=utf-8');
  };
  const nomeEscopo = empresaSel?.nome || (escopo === 'minhas' ? 'Minhas redes' : nomeRede.get(escopo) || 'Todas as redes');
  const exportarPdf = async () => {
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const linhas = linhasExport();
    doc.setFontSize(13);
    doc.text(`Manifestação de Notas — ${cfg.rotulo}`, 40, 36);
    doc.setFontSize(9);
    doc.text(`${nomeEscopo} · ${linhas.length} nota(s) · ${formatCurrency(totalValor)} · gerado em ${new Date().toLocaleString('pt-BR')}`, 40, 52);
    autoTable(doc, {
      startY: 62,
      styles: { fontSize: 7.5, cellPadding: 3 },
      headStyles: { fillColor: [16, 118, 110] },
      head: [['Rede', 'Empresa', 'Fornecedor', 'Nº NF', 'Emissão', 'Manifestar até', 'Valor', 'Lançando']],
      body: linhas.map(l => [l.rede, l.empresa, l.fornecedor, l.numero, l.emissao, l.prazo, formatCurrency(l.valor), l.lancando]),
      columnStyles: { 6: { halign: 'right' } },
    });
    doc.save(nomeArquivo('pdf'));
  };

  const antiga = esperaDesde(resumo.maisAntiga, agora);
  const subs = {
    aguardando: antiga ? (antiga.texto === 'agora' ? 'chegou agora' : `mais antiga há ${antiga.texto}`) : 'tudo em dia',
    prazo: resumo.vencidas > 0 ? `${resumo.vencidas} já ${resumo.vencidas === 1 ? 'vencida' : 'vencidas'}` : 'até 5 dias',
    em_lancamento: `${resumo.comVoce} com você`,
    devolvida: 'esperando o cliente',
    cobrar: 'cliente não enviou',
    sem_erp: 'conferir',
    lancada: `emissão ${diaMes(dataDe)} a ${diaMes(dataAte)}`,
  };
  const cartoes = CARTOES.map(id => ({ id, rotulo: FILAS[id].rotulo, dica: FILAS[id].dica, valor: resumo[id], sub: subs[id], alerta: id === 'prazo' && resumo.prazo > 0 }));
  const inputCls = 'h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-[12.5px] focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40';

  return (
    <div>
      <PageHeader title="Manifestação de Notas" description="O que falta lançar em cada empresa e o prazo de manifestação das notas" />

      <div className="flex items-center justify-between gap-x-4 gap-y-2 flex-wrap mb-4">
        <p className="text-[13px] text-gray-600 dark:text-gray-300">
          {porRede.length} {porRede.length === 1 ? 'rede' : 'redes'} · {totalEmpresas} {totalEmpresas === 1 ? 'empresa' : 'empresas'}
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={() => setVerSync(v => !v)} aria-expanded={verSync} className={botaoSync.cls}>
            {resumoSync.comFalha > 0 || resumoSync.semEmpresa > 0 ? <AlertTriangle className="h-4 w-4" /> : <CloudDownload className="h-4 w-4 text-gray-400" />}
            {botaoSync.texto}
          </button>
          <MenuRedes redes={redes} escopo={escopo} onEscopo={trocarEscopo} minhas={minhas} onMinhas={trocarMinhas} />
          <MenuExportar disabled={!filtradas.length} onCsv={exportarCsv} onPdf={exportarPdf} />
          <button type="button" onClick={() => carregar()} disabled={loading} aria-label="Atualizar" title="Atualizar" className={BTN_TOPO}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {verSync && (
        <PainelSincronizacaoNf key={escopo} rede={redeSel} situacaoSync={situacaoSync} resumo={resumoSync} onEscolherRede={trocarEscopo}
          onMudou={carregarSituacoes} onNotas={() => carregar({ silencioso: true })} onToast={setToast}
          onCombustivel={() => carregarCombustiveis().catch(() => {})} />
      )}

      <FilaCartoes cartoes={cartoes} ativo={fila === 'vencidas' ? 'prazo' : fila} onEscolher={trocarFila} />

      {error && (
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 rounded-xl p-4 mb-4 text-sm text-red-800 dark:text-red-300 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
          <p>{error}</p>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[440px_minmax(0,1fr)] gap-4 items-start">
        <FilaEmpresas redes={porRede} selecionada={empresaSel?.id || null} onSelecionar={setEmpresaId} agora={agora}
          soPendencia={soPendencia} onSoPendencia={(v) => { setSoPendencia(v); gravar(localStorage, 'cci_nf_so_pendencia', v); }} />

        <section aria-label="Notas" className="bg-white dark:bg-slate-900 rounded-xl border border-gray-200/70 dark:border-white/10 min-w-0">
          <div className="flex items-center gap-2 flex-wrap px-4 pt-3">
            <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{cfg.rotulo}</h2>
            {empresaSel && (
              <button type="button" onClick={() => setEmpresaId(null)} title="Ver todas as empresas"
                className="inline-flex items-center gap-1.5 max-w-full rounded-full bg-blue-50 dark:bg-blue-500/15 px-2.5 py-1 text-[12.5px] font-medium text-blue-800 dark:text-blue-300">
                <Building2 className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{empresaSel.nome}</span><X className="h-3.5 w-3.5 shrink-0" />
              </button>
            )}
            {(fila === 'prazo' || fila === 'vencidas') && (
              <div className="ml-auto inline-flex rounded-lg bg-gray-100 dark:bg-white/[0.06] p-0.5 text-[12.5px]">
                {[['prazo', `Até 5 dias (${resumo.prazo})`], ['vencidas', `Vencidas (${resumo.vencidas})`]].map(([id, texto]) => (
                  <button key={id} type="button" aria-pressed={fila === id} onClick={() => trocarFila(id)}
                    className={`rounded-md px-2.5 py-1 font-medium ${fila === id ? 'bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-600 dark:text-gray-300'}`}>{texto}</button>
                ))}
              </div>
            )}
          </div>
          <FiltrosFlutuantes>
            <div className="flex items-center gap-2 flex-wrap px-4 py-3">
              <div className="relative flex-1 min-w-[13rem]">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input type="search" value={busca} onChange={e => setBusca(e.target.value)} aria-label="Buscar notas" placeholder="Fornecedor, nº ou chave"
                  className={`${inputCls} w-full pl-8`} />
              </div>
              {cfg.periodo && (
                <span className="inline-flex items-center gap-1.5" title="Período de emissão das notas lançadas">
                  <CalendarRange className="h-4 w-4 text-gray-400" />
                  <input type="date" aria-label="Emissão de" value={dataDe} onChange={e => setDataDe(e.target.value)} className={inputCls} />
                  <span className="text-[12px] text-gray-500">a</span>
                  <input type="date" aria-label="Emissão até" value={dataAte} onChange={e => setDataAte(e.target.value)} className={inputCls} />
                </span>
              )}
              {fila !== 'cobrar' && (
                <select aria-label="Situação na SEFAZ" value={filtroSituacao} onChange={e => setFiltroSituacao(e.target.value)} className={inputCls}>
                  <option value="todas">Toda situação NFe</option>
                  <option value="0">Sem manifestação</option>
                  <option value="1">Confirmação da operação</option>
                </select>
              )}
              <span className="inline-flex items-center gap-1.5">
                <ArrowDownUp className="h-4 w-4 text-gray-400" />
                <select aria-label="Ordem" value={ordem} onChange={e => setOrdemEscolhida(e.target.value)} className={inputCls}>
                  <option value="antigas">Mais antigas primeiro</option>
                  <option value="recentes">Mais recentes primeiro</option>
                  {!cfg.periodo && <option value="prazo">Prazo mais próximo</option>}
                </select>
              </span>
            </div>
          </FiltrosFlutuantes>
          <div className="border-t border-gray-100 dark:border-white/10">
            {loading ? (
              <p className="p-12 flex items-center justify-center gap-3 text-sm text-gray-500"><Loader2 className="h-5 w-5 animate-spin text-blue-600" /> Carregando...</p>
            ) : (
              <FilaNotas key={`${fila}|${escopo}|${empresaSel?.id || ''}|${busca}`} notas={filtradas} fila={{ ...cfg, id: fila }} agora={agora}
                mostrarEmpresa={!empresaSel} mostrarRede={!empresaSel && !redeSel} nomeRede={(n) => nomeRede.get(chaveRedeDe(n.cliente)) || 'Sem rede'}
                vazio={busca.trim() || filtroSituacao !== 'todas' ? 'Nenhuma nota com esses filtros.' : `${cfg.vazio}${empresaSel ? ` em ${empresaSel.nome}` : ''}.`} />
            )}
          </div>
        </section>
      </div>

      {toast && <Toast tipo={toast.tipo} mensagem={toast.mensagem} onClose={() => setToast(null)} />}
    </div>
  );
}
