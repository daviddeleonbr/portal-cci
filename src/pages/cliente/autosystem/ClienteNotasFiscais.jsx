// Notas Fiscais a Manifestar (cliente Autosystem) — MESMO fluxo do Webposto.
// O cliente sincroniza as notas "a manifestar" do Autosystem, vê o panorama
// por status e clica pra abrir e complementar (produtos + anexos), depois
// "Envia à CCI". A sincronização traz as notas do banco remoto Autosystem
// (via Edge Function) pra tabela `nf_manifestacao` do Supabase — daí em
// diante o pipeline é idêntico ao Webposto.

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FileSpreadsheet, RefreshCw, Loader2, AlertCircle, Search,
  ChevronRight, ScanBarcode, Calendar, Paperclip, CalendarRange, SlidersHorizontal,
} from 'lucide-react';
import PageHeader from '../../../components/ui/PageHeader';
import Toast from '../../../components/ui/Toast';
import EmpresaSeletorCompartilhado from '../../../components/vendas/EmpresaMultiSelect';
import { useClienteSession } from '../../../hooks/useAuth';
import { useEmpresaAtiva } from '../../../contexts/EmpresaAtivaContext';
import * as nfService from '../../../services/notaManifestacaoService';
import { formatCurrency } from '../../../utils/format';
import { numeroNotaDaChave, serieDaChave, formatNumeroNota } from '../../../utils/nfe';
import InputData from '../../../components/ui/InputData';
import Modal from '../../../components/ui/Modal';
import AbasPagina from '../../../components/ui/AbasPagina';
import { useAtualizacaoAutomatica } from '../../../hooks/useAtualizacaoAutomatica';
import ModalLerChaveNota from '../../../components/nf/ModalLerChaveNota';
import SeloPrazoManifestacao from '../../../components/nf/SeloPrazoManifestacao';

const STATUS_PILLS = {
  pendente:         { label: 'Pendente',      bg: 'bg-gray-100 dark:bg-white/[0.06]',      text: 'text-gray-700 dark:text-gray-300',     dot: 'bg-gray-400' },
  em_preenchimento: { label: 'Preenchendo',   bg: 'bg-amber-50 dark:bg-amber-500/15',      text: 'text-amber-700 dark:text-amber-300',   dot: 'bg-amber-500' },
  enviada:          { label: 'Enviada à CCI', bg: 'bg-blue-50 dark:bg-blue-500/15',        text: 'text-blue-700 dark:text-blue-300',     dot: 'bg-blue-500' },
  lancada:          { label: 'Lançada',       bg: 'bg-emerald-50 dark:bg-emerald-500/15',  text: 'text-emerald-700 dark:text-emerald-300', dot: 'bg-emerald-500' },
  devolvida:        { label: 'Devolvida',     bg: 'bg-rose-50 dark:bg-rose-500/15',        text: 'text-rose-700 dark:text-rose-300',     dot: 'bg-rose-500' },
};

function fmtData(iso) {
  if (!iso) return '—';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '—';
}

// Janela padrão: últimos ~90 dias até o fim do mês atual. As notas "a
// manifestar" costumam abranger mais de um mês (prazo de manifestação), então
// abrimos mais que o mês corrente pra não esconder pendências.
function inicioPeriodoPadrao() {
  const d = new Date(); d.setDate(d.getDate() - 90);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fimMesAtual() {
  const d = new Date();
  const u = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return `${u.getFullYear()}-${String(u.getMonth() + 1).padStart(2, '0')}-${String(u.getDate()).padStart(2, '0')}`;
}

function chaveAbreviada(chave) {
  if (!chave || chave.length < 12) return chave || '—';
  return `${chave.slice(0, 4)}…${chave.slice(-8)}`;
}

export default function ClienteNotasFiscais() {
  const session = useClienteSession();
  // Sem esta permissão (só a CCI libera), a RLS esconde as pendentes até o
  // usuário ler a chave da nota (migration 280). Aqui só mudam os textos.
  const vePendentes = (session?.usuario?.permissoes || []).includes('notas_fiscais_ver_pendentes');
  const asRede = session?.asRede;
  const redeId = asRede?.id;
  const navigate = useNavigate();

  const { empresaId, setEmpresaId, empresasDisponiveis } = useEmpresaAtiva();
  const empresaAtual = useMemo(
    () => empresasDisponiveis.find(c => c.id === empresaId) || null,
    [empresasDisponiveis, empresaId],
  );
  const empresasSelIds = useMemo(() => new Set(empresaId ? [empresaId] : []), [empresaId]);

  const [notas, setNotas] = useState([]);
  // Prazo de manifestação de cada nota (90 dias, ou 20/35 para combustível — migration 269).
  const [prazos, setPrazos] = useState(() => new Map());
  useEffect(() => {
    const ids = [...new Set(notas.map(n => n.cliente_id).filter(Boolean))];
    if (!ids.length) { setPrazos(new Map()); return; }
    let vivo = true;
    nfService.prazosManifestacao(ids).then(m => { if (vivo) setPrazos(m); }).catch(() => { if (vivo) setPrazos(new Map()); });
    return () => { vivo = false; };
  }, [notas]);
  const [loading, setLoading] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [lendoNota, setLendoNota] = useState(false);   // leitor do código de barras do DANFE
  const [error, setError] = useState(null);
  const [tabStatus, setTabStatus] = useState('pendente');
  const [busca, setBusca] = useState('');
  const [dataDe, setDataDe] = useState(inicioPeriodoPadrao());
  const [dataAte, setDataAte] = useState(fimMesAtual());
  const [toast, setToast] = useState(null);
  // Mobile: quando a busca (último filtro) sai da tela por cima, aparece um
  // botão de filtro flutuante no topo/direita que abre os filtros num bottom sheet.
  const [buscaEl, setBuscaEl] = useState(null);
  const [filtrosForaDaTela, setFiltrosForaDaTela] = useState(false);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  useEffect(() => {
    if (!buscaEl) return undefined;
    const ALTURA_HEADER = 64; // header sticky h-16 do ClienteLayout
    const obs = new IntersectionObserver(([e]) => {
      setFiltrosForaDaTela(!e.isIntersecting && e.boundingClientRect.top < ALTURA_HEADER);
    }, { rootMargin: `-${ALTURA_HEADER}px 0px 0px 0px` });
    obs.observe(buscaEl);
    return () => obs.disconnect();
  }, [buscaEl]);

  const carregar = useCallback(async ({ silencioso = false } = {}) => {
    if (!empresaAtual?.id) { setNotas([]); return; }
    if (!silencioso) { setLoading(true); setError(null); }
    try {
      const lista = await nfService.listarPorCliente(empresaAtual.id);
      setNotas(lista);
    } catch (err) {
      if (!silencioso) setError(err.message || 'Falha ao carregar notas');
    } finally { if (!silencioso) setLoading(false); }
  }, [empresaAtual?.id]);

  useEffect(() => { carregar(); }, [carregar]);

  // Tempo real: a CCI lançou/devolveu, outra pessoa da rede mexeu…
  const recarregarSilencioso = useCallback(() => carregar({ silencioso: true }), [carregar]);
  useAtualizacaoAutomatica({
    canal: `nf-cliente-${empresaAtual?.id || 'x'}`,
    // sem filtro: o Realtime não entrega DELETE em assinatura filtrada (nota
    // apagada ficava na lista). A RLS limita aos registros que o usuário vê.
    tabelas: [{ table: 'nf_manifestacao' }],
    recarregar: recarregarSilencioso,
    ativo: !!empresaAtual?.id,
  });

  const sincronizar = async () => {
    if (!redeId) {
      setToast({ tipo: 'error', mensagem: 'Rede Autosystem não configurada.' });
      return;
    }
    setSincronizando(true);
    try {
      // No servidor, a REDE inteira (banco remoto é da rede); cada nota vai para
      // a empresa dona pelo CNPJ/código (rede de empresa única recebe todas).
      const r = await nfService.sincronizar({ asRedeId: redeId });
      setToast({
        tipo: 'success',
        mensagem: r.novas > 0
          ? `${r.novas} nova(s) nota(s) sincronizada(s)${vePendentes ? '' : '. Leia o código da nota para abrir'}`
          : 'Nenhuma nota nova — tudo já estava sincronizado',
      });
      await carregar();
    } catch (err) {
      setToast({ tipo: 'error', mensagem: 'Erro ao sincronizar: ' + (err.message || err) });
    } finally { setSincronizando(false); }
  };

  // Filtro de período (data de emissão) antes de tudo, pra contagens das abas
  // refletirem o período selecionado.
  const notasDoPeriodo = useMemo(() => {
    return notas.filter(n => {
      const d = String(n.data_emissao || '').slice(0, 10);
      if (!d) return false;
      if (dataDe  && d < dataDe)  return false;
      if (dataAte && d > dataAte) return false;
      return true;
    });
  }, [notas, dataDe, dataAte]);

  const contagens = useMemo(() => {
    const c = { pendente: 0, em_preenchimento: 0, enviada: 0, lancada: 0, devolvida: 0 };
    notasDoPeriodo.forEach(n => { c[n.status_portal] = (c[n.status_portal] || 0) + 1; });
    return c;
  }, [notasDoPeriodo]);

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return notasDoPeriodo
      .filter(n => n.status_portal === tabStatus)
      .filter(n => {
        if (!q) return true;
        return [
          n.razao_social_fornecedor, n.cnpj_fornecedor, n.chave_documento,
        ].some(v => String(v || '').toLowerCase().includes(q));
      });
  }, [notasDoPeriodo, tabStatus, busca]);

  if (empresasDisponiveis.length === 0) {
    return (
      <div>
        <PageHeader title="Notas Fiscais" description="Manifestação de notas — Autosystem" />
        <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 rounded-xl p-6 text-sm text-amber-800 dark:text-amber-300 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
          <p>Sua rede ainda não tem <strong>empresas Autosystem</strong> com <code className="font-mono bg-amber-100 dark:bg-amber-500/20 px-1 mx-1 rounded">empresa_codigo</code> vinculado.</p>
        </div>
      </div>
    );
  }

  const totalValor = filtradas.reduce((s, n) => s + Number(n.valor || 0), 0);

  // Filtros reaproveitados na página e no bottom sheet do mobile
  const datasMobile = (
      <div className="md:hidden grid grid-cols-2 gap-2 mb-3">
        <label className="block">
          <span className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold flex items-center gap-1 mb-1">
            <CalendarRange className="h-3 w-3" /> De
          </span>
          <InputData value={dataDe} onChange={e => setDataDe(e.target.value)}
            className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
        </label>
        <label className="block">
          <span className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold mb-1 block">Até</span>
          <InputData value={dataAte} onChange={e => setDataAte(e.target.value)}
            className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
        </label>
      </div>
  );
  const pillsMobile = (
      <div className="sm:hidden -mx-4 px-4 scroll-px-4 flex gap-2 overflow-x-auto snap-x pb-1 mb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {Object.entries(STATUS_PILLS).map(([k, cfg]) => {
          const ativo = tabStatus === k;
          const n = contagens[k] || 0;
          return (
            <button key={k}
              onClick={e => { setTabStatus(k); e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); }}
              className={`snap-start flex-shrink-0 flex items-center gap-1.5 pl-3 pr-1.5 h-9 rounded-full border text-[12.5px] font-medium whitespace-nowrap transition-colors ${
                ativo
                  ? `${cfg.bg} ${cfg.text} border-current/30`
                  : 'bg-white dark:bg-slate-900 border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-300 active:bg-gray-100 dark:active:bg-white/[0.08]'
              }`}>
              <span className={`h-2 w-2 rounded-full ${cfg.dot} flex-shrink-0`} />
              <span>{cfg.label}</span>
              <span className={`min-w-[22px] h-6 px-1.5 rounded-full grid place-items-center font-mono text-[11.5px] font-bold tabular-nums ${
                ativo ? 'bg-white/70 dark:bg-black/20' : 'bg-gray-100 dark:bg-white/[0.06]'
              }`}>{n}</span>
            </button>
          );
        })}
      </div>
  );
  const campoBusca = (
      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
        <input type="text" value={busca} onChange={e => setBusca(e.target.value)}
          placeholder="Buscar por fornecedor, CNPJ ou chave..."
          className="w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 pl-10 pr-4 py-2.5 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 transition-colors" />
      </div>
  );

  return (
    <div>
      {/* Botão de filtro flutuante (mobile) — só quando os filtros saíram da tela */}
      <AnimatePresence>
        {filtrosForaDaTela && !filtrosAbertos && (
          <motion.button type="button" onClick={() => setFiltrosAbertos(true)}
            initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }}
            aria-label="Abrir filtros"
            className="sm:hidden fixed right-4 top-[4.75rem] z-30 flex h-11 w-11 items-center justify-center rounded-full bg-white dark:bg-slate-800 border border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-200 shadow-lg active:scale-95">
            <SlidersHorizontal className="h-5 w-5" />
            <span className={`absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-slate-800 ${STATUS_PILLS[tabStatus]?.dot || 'bg-gray-400'}`} />
          </motion.button>
        )}
      </AnimatePresence>
      <Modal open={filtrosAbertos} onClose={() => setFiltrosAbertos(false)} title="Filtros"
        footer={
          <button type="button" onClick={() => setFiltrosAbertos(false)}
            className="w-full h-11 rounded-lg bg-gray-900 dark:bg-white text-white dark:text-gray-900 text-sm font-semibold">
            Ver {filtradas.length} {filtradas.length === 1 ? 'nota' : 'notas'}
          </button>
        }>
        {datasMobile}
        {pillsMobile}
        {campoBusca}
      </Modal>

      <PageHeader title="Notas Fiscais" description={asRede?.nome || 'Manifestação de notas recebidas'} acoesNaLinha={empresasDisponiveis.length <= 1}>
        {empresasDisponiveis.length > 1 && (
          <EmpresaSeletorCompartilhado
            single
            clientesRede={empresasDisponiveis}
            selecionadas={empresasSelIds}
            onToggle={(id) => setEmpresaId(id)}
          />
        )}
        <div className="hidden md:flex items-center gap-2">
          <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider flex items-center gap-1 whitespace-nowrap">
            <CalendarRange className="h-3 w-3" /> Emissão entre
          </span>
          <InputData value={dataDe} onChange={e => setDataDe(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-xs focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
          <span className="text-[10px] text-gray-400">e</span>
          <InputData value={dataAte} onChange={e => setDataAte(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-xs focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
        </div>
        <button onClick={() => setLendoNota(true)}
          aria-label="Ler o código de barras da nota"
          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 sm:px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors min-w-[44px] justify-center">
          <ScanBarcode className="h-4 w-4" />
          <span className="hidden sm:inline">Ler nota</span>
        </button>
        <button onClick={sincronizar} disabled={sincronizando || !empresaAtual}
          aria-label="Sincronizar com Autosystem"
          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 sm:px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50 min-w-[44px] justify-center">
          {sincronizando
            ? <Loader2 className="h-4 w-4 animate-spin" />
            : <RefreshCw className="h-4 w-4" />}
          <span className="hidden sm:inline">Sincronizar</span>
        </button>
      </PageHeader>

      {/* Datas no mobile (abaixo do header) */}
      {datasMobile}

      {/* Status — abas (no celular a faixa rola na horizontal; as pills ficam só
          na gaveta de filtros) */}
      <AbasPagina rotulo="Status das notas" ativa={tabStatus} onTrocar={setTabStatus}
        abas={Object.entries(STATUS_PILLS).map(([k, cfg]) => ({ id: k, rotulo: cfg.label, contador: contagens[k] || 0 }))}>
        {/* Busca */}
        <div ref={setBuscaEl}>{campoBusca}</div>

        {error && (
          <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 rounded-xl p-4 mb-4 text-sm text-red-800 dark:text-red-300 flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
            <p>{error}</p>
          </div>
        )}

        {loading ? (
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-white/10 p-12 flex items-center justify-center gap-3 text-gray-500">
            <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
            <span className="text-sm">Carregando notas...</span>
          </div>
        ) : filtradas.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-white/10 p-12 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 dark:bg-blue-500/15 mb-3">
              <FileSpreadsheet className="h-6 w-6 text-blue-600" />
            </div>
            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
              {tabStatus === 'pendente'
                ? (vePendentes ? 'Nenhuma nota pendente' : 'Leia o código da nota para começar')
                : `Nenhuma nota com status "${STATUS_PILLS[tabStatus]?.label}"`}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              {tabStatus === 'pendente' && (vePendentes
                ? 'Clique em Sincronizar para buscar as notas a manifestar no Autosystem.'
                : 'A nota aparece aqui depois que você lê o código de barras do DANFE ou digita a chave de acesso.')}
            </p>
            {tabStatus === 'pendente' && !vePendentes && (
              <button onClick={() => setLendoNota(true)}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 h-11 text-sm font-semibold text-white hover:bg-blue-700">
                <ScanBarcode className="h-4 w-4" /> Ler nota
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile: cards */}
            <div className="md:hidden space-y-2">
              {filtradas.map(n => (
                <CardNota key={n.id} nota={n} prazoInfo={prazos.get(n.id)} onClick={() => navigate(`/cliente/autosystem/financeiro/notas-fiscais/${n.id}`)} />
              ))}
            </div>

            {/* Desktop: tabela */}
            <div className="hidden md:block bg-white dark:bg-slate-900 rounded-2xl border border-gray-200/60 dark:border-white/10 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[720px]">
                  <thead className="bg-gray-50/80 dark:bg-white/[0.03] border-b border-gray-100 dark:border-white/10">
                    <tr className="text-left text-[10px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                      <th className="px-4 py-2.5">Emissão</th>
                      <th className="px-3 py-2.5">Fornecedor</th>
                      <th className="px-3 py-2.5">Nº NF / Série</th>
                      <th className="px-3 py-2.5 text-center">Produtos</th>
                      <th className="px-3 py-2.5 text-center">Anexos</th>
                      <th className="px-3 py-2.5 text-right">Valor</th>
                      <th className="px-2 py-2.5"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                    {filtradas.map(n => (
                      <tr key={n.id}
                        onClick={() => navigate(`/cliente/autosystem/financeiro/notas-fiscais/${n.id}`)}
                        className="hover:bg-blue-50/30 dark:hover:bg-blue-500/[0.07] cursor-pointer transition-colors">
                        <td className="px-4 py-3 font-mono tabular-nums text-[12.5px] text-gray-700 dark:text-gray-300 whitespace-nowrap">{fmtData(n.data_emissao)}</td>
                        <td className="px-3 py-3">
                          <p className="text-[12.5px] font-medium text-gray-900 dark:text-gray-100 truncate max-w-[280px]" title={n.razao_social_fornecedor}>{n.razao_social_fornecedor || '—'}</p>
                          <p className="text-[10.5px] text-gray-400 dark:text-gray-500 font-mono">{n.cnpj_fornecedor || '—'}</p>
                          <SeloPrazoManifestacao nota={n} info={prazos.get(n.id)} className="mt-1" />
                        </td>
                        <td className="px-3 py-3">
                          {(() => {
                            const num = numeroNotaDaChave(n.chave_documento);
                            const ser = serieDaChave(n.chave_documento);
                            return (
                              <>
                                <p className="font-mono tabular-nums text-[13px] font-semibold text-gray-900 dark:text-gray-100">
                                  {num != null ? formatNumeroNota(num) : '—'}
                                </p>
                                <p className="text-[10px] text-gray-400 dark:text-gray-500 font-mono">
                                  {ser != null ? `série ${ser}` : '—'}
                                </p>
                              </>
                            );
                          })()}
                        </td>
                        <td className="px-3 py-3 text-center font-mono tabular-nums text-[12px] text-gray-700 dark:text-gray-300">{n.qtdProdutos}</td>
                        <td className="px-3 py-3 text-center text-[11px] text-gray-700 dark:text-gray-300">
                          <span className="inline-flex items-center gap-1">
                            <Paperclip className="h-3 w-3 text-gray-400" />
                            {n.qtdNotaFiscal + n.qtdBoleto}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-[12.5px] font-semibold text-gray-900 dark:text-gray-100">{formatCurrency(n.valor)}</td>
                        <td className="px-2 py-3">
                          <ChevronRight className="h-4 w-4 text-gray-300 dark:text-gray-600" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-gray-50/60 dark:bg-white/[0.03] border-t-2 border-gray-200 dark:border-white/10">
                    <tr className="font-semibold">
                      <td colSpan={5} className="px-4 py-2 text-[11.5px] text-gray-700 dark:text-gray-300">
                        Total: {filtradas.length} {filtradas.length === 1 ? 'nota' : 'notas'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[12.5px] text-gray-900 dark:text-gray-100">{formatCurrency(totalValor)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </>
        )}
      </AbasPagina>

      {lendoNota && (
        <ModalLerChaveNota
          abrir={(id) => { setLendoNota(false); navigate(`/cliente/autosystem/financeiro/notas-fiscais/${id}`); }}
          sincronizar={async () => { await nfService.sincronizar({ asRedeId: redeId }); await carregar({ silencioso: true }); }}
          onFechar={() => setLendoNota(false)} />
      )}
      {toast && <Toast tipo={toast.tipo} mensagem={toast.mensagem} onClose={() => setToast(null)} />}
    </div>
  );
}

function CardNota({ nota, prazoInfo, onClick }) {
  const cfg = STATUS_PILLS[nota.status_portal] || STATUS_PILLS.pendente;
  return (
    <motion.button
      onClick={onClick}
      whileTap={{ scale: 0.99 }}
      className="w-full text-left bg-white dark:bg-slate-900 rounded-xl border border-gray-200/60 dark:border-white/10 active:bg-blue-50/30 dark:active:bg-blue-500/[0.08] transition-colors p-3">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-gray-900 dark:text-gray-100 truncate">{nota.razao_social_fornecedor || '—'}</p>
          <p className="text-[10.5px] text-gray-400 dark:text-gray-500 font-mono">{nota.cnpj_fornecedor || '—'}</p>
        </div>
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${cfg.bg} ${cfg.text}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
          {cfg.label}
        </span>
      </div>
      <SeloPrazoManifestacao nota={nota} info={prazoInfo} className="mb-1.5" />
      <div className="flex items-center gap-3 text-[11px] text-gray-500 dark:text-gray-400 mb-1.5">
        <span className="inline-flex items-center gap-1">
          <Calendar className="h-3 w-3" />
          {fmtData(nota.data_emissao)}
        </span>
        <span className="inline-flex items-center gap-1">
          <Paperclip className="h-3 w-3" />
          {nota.qtdNotaFiscal + nota.qtdBoleto} anexos
        </span>
        <span className="ml-auto font-mono tabular-nums text-[13px] font-bold text-gray-900 dark:text-gray-100">
          {formatCurrency(nota.valor)}
        </span>
      </div>
      {(() => {
        const num = numeroNotaDaChave(nota.chave_documento);
        const ser = serieDaChave(nota.chave_documento);
        return num != null ? (
          <p className="text-[10.5px] text-gray-500 dark:text-gray-400">
            <span className="font-mono tabular-nums font-semibold text-gray-700 dark:text-gray-300">NF nº {formatNumeroNota(num)}</span>
            {ser != null && <span className="ml-1">· série {ser}</span>}
          </p>
        ) : (
          <p className="text-[10px] text-gray-400 dark:text-gray-500 font-mono truncate">{chaveAbreviada(nota.chave_documento)}</p>
        );
      })()}
    </motion.button>
  );
}
