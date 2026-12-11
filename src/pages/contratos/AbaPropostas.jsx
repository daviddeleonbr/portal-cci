// Aba "Propostas" da página Contratos.
// Lista propostas + modal de criação/edição com seleção de itens do
// catálogo de Serviços Oferecidos.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Plus, Search, Pencil, Trash2, Send, CheckCircle2, XCircle, Loader2,
  Link2 as LinkIcon, Eye, ShieldCheck, MapPin,
  FileText, MoreHorizontal, Receipt, FileDown, Users,
} from 'lucide-react';
import { calcularCustoFuncionario } from '../../utils/custoFuncionario';
import PropostaImpressa from '../../components/contratos/PropostaImpressa';
import Modal from '../../components/ui/Modal';
import FiltrosFlutuantes from '../../components/ui/FiltrosFlutuantes';
import { TableSkeleton } from '../../components/ui/LoadingSkeleton';
import { formatCurrency, formatDate } from '../../utils/format';
import * as propostasService from '../../services/propostasService';
import * as servicosService from '../../services/servicosOferecidosService';
import * as clientesService from '../../services/clientesService';
import * as contratosService from '../../services/contratosService';
import { isoDataBR } from '../../utils/dataBR';

const CAT_LABEL = { bpo: 'BPO', fiscal: 'Fiscal', consultoria: 'Consultoria', tecnologia: 'Tecnologia', treinamento: 'Treinamento', outro: 'Outros' };
const CAT_ORDEM = ['bpo', 'fiscal', 'consultoria', 'tecnologia', 'treinamento', 'outro'];
const rotuloCategoria = (c) => CAT_LABEL[c] || (c ? c[0].toUpperCase() + c.slice(1) : 'Outros');
// Agrupa itens por categoria preservando o índice original (usado nos handlers).
function agruparItensPorCategoria(itens) {
  const map = new Map();
  itens.forEach((it, idx) => {
    const c = it.categoria || 'outro';
    if (!map.has(c)) map.set(c, []);
    map.get(c).push({ it, idx });
  });
  const rank = c => { const i = CAT_ORDEM.indexOf(c); return i < 0 ? 99 : i; };
  return [...map.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([cat, linhas]) => ({ cat, label: rotuloCategoria(cat), linhas }));
}

const STATUS_STYLE = {
  rascunho:   'bg-gray-100   text-gray-600    border-gray-200',
  enviada:    'bg-blue-50    text-blue-700    border-blue-200',
  aceita:     'bg-emerald-50 text-emerald-700 border-emerald-200',
  rejeitada:  'bg-rose-50    text-rose-700    border-rose-200',
  expirada:   'bg-amber-50   text-amber-700   border-amber-200',
  convertida: 'bg-violet-50  text-violet-700  border-violet-200',
};

export default function AbaPropostas({ showToast }) {
  const [propostas, setPropostas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState('todos');
  const [modal, setModal] = useState({ open: false, propostaId: null });
  const [converterId, setConverterId] = useState(null);
  const [aceitesProp, setAceitesProp] = useState(null); // proposta p/ ver comprovante
  const [custoFuncAberto, setCustoFuncAberto] = useState(false); // parâmetros do custo do funcionário

  const carregar = useCallback(async () => {
    try {
      setLoading(true);
      const data = await propostasService.listarPropostas();
      setPropostas(data);
    } catch (err) {
      showToast('error', 'Erro ao carregar propostas: ' + err.message);
    } finally { setLoading(false); }
  }, [showToast]);

  useEffect(() => { carregar(); }, [carregar]);

  const remover = async (p) => {
    if (p.status === 'aceita') {
      showToast('error', 'Proposta aceita — exclua a aceitação primeiro (botão do escudo) para poder remover.');
      return;
    }
    if (!confirm(`Remover a proposta "${p.titulo}"?`)) return;
    try {
      await propostasService.excluirProposta(p.id);
      showToast('success', 'Proposta removida');
      await carregar();
    } catch (err) { showToast('error', err.message); }
  };

  const transicao = async (p, novoStatus, msg) => {
    try {
      await propostasService.alterarStatus(p.id, novoStatus);
      showToast('success', msg);
      await carregar();
    } catch (err) { showToast('error', err.message); }
  };

  // Pré-visualiza a proposta como o cliente a verá (abre a página pública).
  const visualizar = async (p) => {
    try {
      const token = await propostasService.gerarLinkPublico(p.id);
      window.open(propostasService.montarLinkPublico(token), '_blank', 'noopener');
    } catch (err) { showToast('error', 'Não foi possível abrir a prévia: ' + err.message); }
  };

  // PDF da proposta (admin) — funciona mesmo expirada: lê a proposta completa
  // direto (não pela página pública) e imprime no papel timbrado da CCI.
  const [imprimindo, setImprimindo] = useState(null);   // proposta completa em impressão
  const [gerandoPdfId, setGerandoPdfId] = useState(null);
  const gerarPdf = async (p) => {
    setGerandoPdfId(p.id);
    try {
      const completa = await propostasService.buscarProposta(p.id);
      // Argumento "custo de um funcionário" (se ligado): parâmetros gerais.
      if (completa.mostrar_custo_funcionario && completa.modelo !== 'consultiva') {
        completa._custoParams = await propostasService.buscarParamsCustoFuncionario().catch(() => null);
      }
      setImprimindo(completa);
    }
    catch (err) { showToast('error', 'Não foi possível gerar o PDF: ' + err.message); }
    finally { setGerandoPdfId(null); }
  };
  const fimImpressao = useCallback(() => setImprimindo(null), []);

  // Gera (ou reaproveita) o token e copia o link público da proposta.
  const copiarLink = async (p) => {
    try {
      const token = await propostasService.gerarLinkPublico(p.id);
      const link = propostasService.montarLinkPublico(token);
      try { await navigator.clipboard.writeText(link); showToast('success', 'Link copiado: ' + link); }
      catch { window.prompt('Copie o link público da proposta:', link); }
    } catch (err) { showToast('error', 'Não foi possível gerar o link: ' + err.message); }
  };

  const filtradas = propostas.filter(p => {
    if (filtroStatus !== 'todos' && p.status !== filtroStatus) return false;
    if (busca) {
      const q = busca.toLowerCase();
      if (!p.titulo?.toLowerCase().includes(q) && !p.cliente_nome?.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const totaisPorStatus = useMemo(() => {
    const acc = { rascunho: 0, enviada: 0, aceita: 0, valorAceita: 0 };
    propostas.forEach(p => {
      if (p.status === 'rascunho') acc.rascunho++;
      if (p.status === 'enviada')  acc.enviada++;
      if (p.status === 'aceita')   { acc.aceita++; acc.valorAceita += contratosService.valorDaProposta(p).valor; }
    });
    return acc;
  }, [propostas]);

  return (
    <div>
      {/* Documento de impressão (portal fora do app) — some ao fechar a impressão */}
      <PropostaImpressa proposta={imprimindo} onFim={fimImpressao} />

      {/* Header da aba */}
      <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Propostas comerciais</h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Monte propostas usando o catálogo de serviços oferecidos.
          </p>
        </div>
        <div className="flex items-center gap-2">
        <button onClick={() => setCustoFuncAberto(true)}
          title="Parâmetros do argumento 'custo mensal de um funcionário'"
          className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors">
          <Users className="h-4 w-4" /> Custo do funcionário
        </button>
        <button onClick={() => setModal({ open: true, propostaId: null })}
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors shadow-sm">
          <Plus className="h-4 w-4" /> Nova proposta
        </button>
        </div>
      </div>

      <ModalCustoFuncionario open={custoFuncAberto} onClose={() => setCustoFuncAberto(false)} showToast={showToast} />

      {/* KPIs */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mb-4 px-4 py-2.5 bg-white rounded-lg border border-gray-200/60">
        <KpiInline label="Rascunho"   value={totaisPorStatus.rascunho}             color="gray"    />
        <span className="h-5 w-px bg-gray-200" />
        <KpiInline label="Enviadas"   value={totaisPorStatus.enviada}              color="blue"    />
        <span className="h-5 w-px bg-gray-200" />
        <KpiInline label="Aceitas"    value={totaisPorStatus.aceita}               color="emerald" />
        <span className="h-5 w-px bg-gray-200" />
        <KpiInline label="Valor aceito" value={formatCurrency(totaisPorStatus.valorAceita)} color="emerald" />
      </div>

      {/* Filtros */}
      <FiltrosFlutuantes className="mb-4" ativos={(busca ? 1 : 0) + (filtroStatus !== 'todos' ? 1 : 0)}>
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input type="text" value={busca} onChange={e => setBusca(e.target.value)}
            placeholder="Buscar por título ou cliente…"
            className="w-full h-10 rounded-lg border border-gray-200 bg-white pl-10 pr-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
        </div>
        <select value={filtroStatus} onChange={e => setFiltroStatus(e.target.value)}
          className="h-10 rounded-lg border border-gray-200 bg-white px-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100">
          <option value="todos">Todos os status</option>
          {propostasService.STATUS.map(s => (
            <option key={s.key} value={s.key}>{s.label}</option>
          ))}
        </select>
      </div>
      </FiltrosFlutuantes>

      {/* Tabela */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
        className="bg-white rounded-xl border border-gray-200/60 overflow-hidden shadow-sm">
        {loading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : filtradas.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <Receipt className="h-10 w-10 text-gray-300 mx-auto mb-3" />
            <p className="text-sm font-medium text-gray-800 mb-1">Nenhuma proposta encontrada</p>
            <p className="text-xs text-gray-400">Clique em "Nova proposta" para criar a primeira.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-xs text-gray-500 uppercase">
                  <th className="text-left  px-6 py-3 font-medium">Proposta</th>
                  <th className="text-left  px-6 py-3 font-medium">Cliente</th>
                  <th className="text-right px-6 py-3 font-medium">Valor</th>
                  <th className="text-left  px-6 py-3 font-medium">Data</th>
                  <th className="text-center px-6 py-3 font-medium">Status</th>
                  <th className="px-6 py-3 w-36"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {filtradas.map((p, i) => {
                  const meta = propostasService.metaStatus(p.status);
                  return (
                    <motion.tr key={p.id}
                      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.02 }}
                      className="hover:bg-gray-50/50 transition-colors group cursor-pointer"
                      onClick={() => setModal({ open: true, propostaId: p.id })}>
                      <td className="px-6 py-3">
                        <p className="text-sm font-medium text-gray-900">{p.titulo}</p>
                        {p.descricao && <p className="text-xs text-gray-500 mt-0.5 max-w-md truncate">{p.descricao}</p>}
                      </td>
                      <td className="px-6 py-3">
                        <p className="text-sm font-medium text-gray-900">{p.cliente_nome}</p>
                        {p.cliente_cnpj && <p className="text-xs text-gray-400 font-mono">{p.cliente_cnpj}</p>}
                      </td>
                      <td className="px-6 py-3 text-right font-semibold text-gray-900 tabular-nums">
                        {p.modelo === 'consultiva'
                          ? <>{formatCurrency(Number(p.investimento_valor || 0))}<span className="text-[10px] font-normal text-gray-400"> {p.investimento_periodicidade === 'anual' ? '/ano' : p.investimento_periodicidade === 'unico' ? 'único' : '/mês'}</span></>
                          : formatCurrency(Number(p.valor_total || 0))}
                      </td>
                      <td className="px-6 py-3 text-xs text-gray-600">
                        {formatDate(p.data_proposta)}
                        {p.valida_ate && <p className="text-[10.5px] text-gray-400">Válida até {formatDate(p.valida_ate)}</p>}
                      </td>
                      <td className="px-6 py-3 text-center">
                        <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-medium ${STATUS_STYLE[p.status]}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-6 py-3" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          {p.status === 'rascunho' && (
                            <button onClick={() => transicao(p, 'enviada', 'Marcada como enviada')}
                              className="rounded-md p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition-colors" title="Marcar como enviada">
                              <Send className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {p.status === 'enviada' && (
                            <>
                              <button onClick={() => transicao(p, 'aceita', 'Proposta aceita')}
                                className="rounded-md p-1.5 text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors" title="Aceitar">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              </button>
                              <button onClick={() => transicao(p, 'rejeitada', 'Proposta rejeitada')}
                                className="rounded-md p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition-colors" title="Rejeitar">
                                <XCircle className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          {(p.status === 'aceita' || p.status === 'convertida') && (
                            <button onClick={() => setAceitesProp(p)}
                              className="rounded-md p-1.5 text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors" title="Comprovante de aceite">
                              <ShieldCheck className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button onClick={() => gerarPdf(p)} disabled={gerandoPdfId === p.id}
                            className="rounded-md p-1.5 text-gray-400 hover:text-teal-600 hover:bg-teal-50 transition-colors disabled:opacity-50" title="Gerar PDF da proposta">
                            {gerandoPdfId === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
                          </button>
                          <button onClick={() => visualizar(p)}
                            className="rounded-md p-1.5 text-gray-400 hover:text-teal-600 hover:bg-teal-50 transition-colors" title="Pré-visualizar como o cliente vê">
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button onClick={() => copiarLink(p)}
                            className="rounded-md p-1.5 text-gray-400 hover:text-teal-600 hover:bg-teal-50 transition-colors" title="Copiar link público">
                            <LinkIcon className="h-3.5 w-3.5" />
                          </button>
                          <button onClick={() => setModal({ open: true, propostaId: p.id })}
                            className="rounded-md p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition-colors" title="Editar">
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button onClick={() => remover(p)}
                            className="rounded-md p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors" title="Remover">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </motion.tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </motion.div>

      <ModalProposta
        open={modal.open}
        propostaId={modal.propostaId}
        onClose={() => setModal({ open: false, propostaId: null })}
        onSaved={() => { setModal({ open: false, propostaId: null }); carregar(); }}
        onConverter={(id) => { setModal({ open: false, propostaId: null }); setConverterId(id); }}
        showToast={showToast}
      />

      <ModalConverter
        propostaId={converterId}
        onClose={() => setConverterId(null)}
        onDone={() => { setConverterId(null); carregar(); }}
        showToast={showToast}
      />

      <ModalAceites
        proposta={aceitesProp}
        onClose={() => setAceitesProp(null)}
        onExcluido={() => { setAceitesProp(null); carregar(); }}
        showToast={showToast}
      />
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// Modal: comprovante(s) de aceite (prova: data, IP, dispositivo, local)
// ═══════════════════════════════════════════════════════════
function ModalAceites({ proposta, onClose, onExcluido, showToast }) {
  const [aceites, setAceites] = useState(null);
  const [loading, setLoading] = useState(false);
  const [excluindo, setExcluindo] = useState(false);

  const excluir = async () => {
    if (!proposta) return;
    if (!confirm('Excluir a aceitação desta proposta? Os comprovantes serão removidos e a proposta volta para "enviada".')) return;
    setExcluindo(true);
    try {
      await propostasService.excluirAceitacao(proposta.id);
      showToast('success', 'Aceitação excluída');
      onExcluido?.();
    } catch (e) { showToast('error', 'Erro ao excluir aceitação: ' + e.message); }
    finally { setExcluindo(false); }
  };
  useEffect(() => {
    if (!proposta) { setAceites(null); return; }
    let cancel = false;
    (async () => {
      try { setLoading(true); const a = await propostasService.listarAceites(proposta.id); if (!cancel) setAceites(a); }
      catch (e) { if (!cancel) { showToast('error', 'Erro ao carregar comprovante: ' + e.message); onClose(); } }
      finally { if (!cancel) setLoading(false); }
    })();
    return () => { cancel = true; };
  }, [proposta, onClose, showToast]);

  const fmtDataHora = (iso) => {
    try { const d = new Date(iso); const p = n => String(n).padStart(2, '0'); return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; }
    catch { return '—'; }
  };

  return (
    <Modal open={!!proposta} onClose={onClose} title="Comprovante de aceite" size="md"
      footer={proposta?.status === 'aceita' ? (
        <div className="flex justify-between items-center w-full gap-3">
          <button type="button" onClick={excluir} disabled={excluindo}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-700 hover:bg-rose-100 transition-colors disabled:opacity-50">
            {excluindo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            Excluir aceitação
          </button>
          <button type="button" onClick={onClose}
            className="rounded-lg px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors">Fechar</button>
        </div>
      ) : undefined}>
      {loading || !aceites ? (
        <div className="flex items-center justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-emerald-500" /></div>
      ) : aceites.length === 0 ? (
        <p className="text-sm text-gray-500 py-6 text-center">Sem registro de aceite para esta proposta.</p>
      ) : (
        <div className="space-y-4">
          {aceites.map((a) => {
            const d = a.dados || {};
            const geo = d.geolocalizacao || {};
            const linha = (rot, val) => val ? (
              <div className="flex gap-2 text-[12px]"><span className="text-gray-400 w-28 flex-shrink-0">{rot}</span><span className="text-gray-700 dark:text-gray-200 break-all">{val}</span></div>
            ) : null;
            return (
              <div key={a.id} className="rounded-xl border border-emerald-200 dark:border-emerald-500/25 bg-emerald-50/40 dark:bg-emerald-500/[0.06] p-4">
                <div className="flex items-center gap-2 mb-3">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <span className="text-[13px] font-semibold text-emerald-800 dark:text-emerald-300">Aceito em {fmtDataHora(a.aceito_em)}</span>
                </div>
                <div className="space-y-1.5">
                  {linha('IP', a.ip)}
                  {linha('Dispositivo', a.user_agent || d.user_agent)}
                  {linha('Plataforma', d.plataforma)}
                  {linha('Idioma', d.idioma)}
                  {linha('Fuso horário', d.fuso)}
                  {linha('Tela', d.tela ? `${d.tela.largura}×${d.tela.altura} (dpr ${d.tela.dpr})` : null)}
                  {linha('Origem (URL)', d.url)}
                  {linha('Referrer', d.referrer)}
                  {linha('Hora no dispositivo', d.ts_cliente ? fmtDataHora(d.ts_cliente) : null)}
                  <div className="flex gap-2 text-[12px] items-start">
                    <span className="text-gray-400 w-28 flex-shrink-0">Localização</span>
                    <span className="text-gray-700 dark:text-gray-200">
                      {geo.status === 'ok' ? (
                        <a href={`https://www.google.com/maps?q=${geo.lat},${geo.lng}`} target="_blank" rel="noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 underline">
                          <MapPin className="h-3.5 w-3.5" /> {Number(geo.lat).toFixed(6)}, {Number(geo.lng).toFixed(6)}
                          {geo.precisao_m ? <span className="text-gray-400 no-underline"> (±{Math.round(geo.precisao_m)}m)</span> : null}
                        </a>
                      ) : geo.status === 'negada' ? 'Permissão negada pelo cliente'
                        : geo.status === 'indisponivel' ? 'Indisponível no dispositivo'
                        : 'Não informada'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

// ═══════════════════════════════════════════════════════════
// Modal: Converter proposta em contrato (por empresa na rede)
// ═══════════════════════════════════════════════════════════
function ModalConverter({ propostaId, onClose, onDone, showToast }) {
  const [proposta, setProposta] = useState(null);
  const [loading, setLoading] = useState(false);
  const [selecionadas, setSelecionadas] = useState(new Set());
  const [gerando, setGerando] = useState(false);

  useEffect(() => {
    if (!propostaId) { setProposta(null); return; }
    let cancelado = false;
    (async () => {
      try {
        setLoading(true);
        const p = await propostasService.buscarProposta(propostaId);
        if (cancelado) return;
        setProposta(p);
        // Por padrão, todas as empresas marcadas.
        const emp = Array.isArray(p.empresas) ? p.empresas : [];
        setSelecionadas(new Set(emp.map((_, i) => i)));
      } catch (e) {
        showToast('error', 'Erro ao carregar proposta: ' + e.message);
        onClose();
      } finally {
        if (!cancelado) setLoading(false);
      }
    })();
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propostaId]);

  const empresas = Array.isArray(proposta?.empresas) ? proposta.empresas : [];
  const ehRede = empresas.length > 0;

  const toggle = (i) => setSelecionadas(prev => {
    const n = new Set(prev);
    n.has(i) ? n.delete(i) : n.add(i);
    return n;
  });

  const gerar = async () => {
    if (!proposta) return;
    setGerando(true);
    try {
      let qtd = 0;
      if (ehRede) {
        const escolhidas = empresas.filter((_, i) => selecionadas.has(i));
        if (escolhidas.length === 0) { showToast('error', 'Selecione ao menos uma empresa.'); setGerando(false); return; }
        for (const emp of escolhidas) {
          await contratosService.criarDeEmpresa(proposta, emp);
          qtd++;
        }
      } else {
        await contratosService.criarDeProposta(proposta);
        qtd = 1;
      }
      await propostasService.alterarStatus(proposta.id, 'convertida');
      showToast('success', `${qtd} contrato(s) criado(s) em Rascunhos. Revise antes de enviar para assinatura.`);
      onDone();
    } catch (e) {
      showToast('error', 'Erro ao gerar contrato: ' + e.message);
    } finally {
      setGerando(false);
    }
  };

  return (
    <Modal open={!!propostaId} onClose={onClose} title="Converter em contrato" size="md"
      footer={(
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose}
            className="rounded-lg px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors">Cancelar</button>
          <button onClick={gerar} disabled={gerando || loading || !proposta}
            className="flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-violet-700 transition-colors disabled:opacity-50">
            {gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />}
            {ehRede ? `Gerar ${selecionadas.size} contrato(s)` : 'Gerar contrato'}
          </button>
        </div>
      )}>
      {loading || !proposta ? (
        <div className="flex items-center justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-violet-500" /></div>
      ) : ehRede ? (
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Esta é uma proposta de rede. Marque as empresas para as quais deseja gerar um <strong>contrato separado</strong> (rascunho):
          </p>
          <div className="rounded-xl border border-gray-200 divide-y divide-gray-100 max-h-[50vh] overflow-y-auto">
            {empresas.map((emp, i) => (
              <label key={i} className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-gray-50">
                <input type="checkbox" checked={selecionadas.has(i)} onChange={() => toggle(i)}
                  className="h-4 w-4 rounded border-gray-300 text-violet-600 focus:ring-violet-400" />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-gray-900 truncate">{emp.nome}</p>
                  {emp.cnpj && <p className="text-[10.5px] text-gray-400 font-mono">{emp.cnpj}</p>}
                </div>
                <span className="text-[13px] font-semibold text-gray-800 tabular-nums whitespace-nowrap">
                  {formatCurrency(Number(emp.total || 0))}
                </span>
              </label>
            ))}
          </div>
          <p className="text-[11px] text-gray-400">
            Cada empresa marcada vira um contrato individual em Rascunhos, com os serviços e o valor daquela empresa.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-gray-600">Gerar um contrato (rascunho) para:</p>
          <div className="rounded-lg border border-gray-200 px-3 py-2.5">
            <p className="text-sm font-semibold text-gray-900">{proposta.cliente_nome}</p>
            {proposta.cliente_cnpj && <p className="text-[11px] text-gray-400 font-mono">{proposta.cliente_cnpj}</p>}
            {(() => {
              const { valor, periodicidade } = contratosService.valorDaProposta(proposta);
              const suf = periodicidade === 'anual' ? '/ano' : periodicidade === 'unico' ? ' (único)' : '/mês';
              return <p className="text-[13px] font-semibold text-gray-800 mt-1">{formatCurrency(valor)}{suf}</p>;
            })()}
          </div>
        </div>
      )}
    </Modal>
  );
}

function KpiInline({ label, value, color }) {
  const colors = {
    gray:    'bg-gray-100   text-gray-600',
    blue:    'bg-blue-50    text-blue-600',
    emerald: 'bg-emerald-50 text-emerald-600',
  };
  return (
    <div className="flex items-center gap-2">
      <span className={`h-2 w-2 rounded-full ${colors[color]}`} />
      <span className="text-[11px] text-gray-500 font-medium uppercase tracking-wide">{label}</span>
      <span className="text-base font-bold text-gray-900 tabular-nums">{value}</span>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// Modal: criar / editar proposta
// Mapeia um serviço do catálogo para um item de proposta.
function servicoParaItem(s) {
  return {
    servico_id:     s.id,
    nome:           s.nome,
    descricao:      s.descricao,
    categoria:      s.categoria,
    periodicidade:  s.periodicidade,
    tipo_valor:     s.tipo_valor || 'fixo',
    unidade:        s.unidade    || null,
    quantidade:     1,
    valor_unitario: Number(s.valor || 0),
  };
}

// ═══════════════════════════════════════════════════════════
function ModalProposta({ open, propostaId, onClose, onSaved, onConverter, showToast }) {
  const [form, setForm] = useState(estadoInicial());
  const [itens, setItens] = useState([]);
  const [loading, setLoading] = useState(false);
  const [salvando, setSalvando] = useState(false);

  // Catálogos auxiliares
  const [clientes, setClientes] = useState([]);
  const [servicos, setServicos] = useState([]);
  const [buscaCliente, setBuscaCliente] = useState('');
  const [buscaServico, setBuscaServico] = useState('');

  function estadoInicial() {
    const hoje = isoDataBR(new Date());
    return {
      cliente_id: '', cliente_nome: '', cliente_cnpj: '', cliente_email: '',
      titulo: '', descricao: '', observacoes: '',
      data_proposta: hoje, valida_ate: '',
      desconto_valor: '0', desconto_percentual: '0',
      status: 'rascunho',
      // Modelo da proposta: 'calculadora' (padrão) | 'consultiva'
      modelo: 'calculadora', conteudo_md: '', investimento_valor: '', investimento_periodicidade: 'mensal',
      mostrar_custo_funcionario: false,
    };
  }

  // Carrega catálogos ao abrir
  useEffect(() => {
    if (!open) return;
    let cancel = false;
    (async () => {
      try {
        const [cls, srv] = await Promise.all([
          clientesService.listarClientes(),
          servicosService.listarServicos({ apenasAtivos: true }),
        ]);
        if (!cancel) {
          setClientes((cls || []).filter(c => c.status === 'ativo'));
          setServicos(srv || []);
          // Nova proposta: já insere todos os serviços ativos como itens
          // (o usuário remove os que não quiser e ajusta os valores).
          if (!propostaId) setItens((srv || []).map(servicoParaItem));
        }
      } catch { /* form funciona mesmo sem catálogos */ }
    })();
    return () => { cancel = true; };
  }, [open, propostaId]);

  // Carrega proposta (modo edição)
  useEffect(() => {
    if (!open) return;
    if (!propostaId) { setForm(estadoInicial()); setItens([]); return; }
    let cancel = false;
    (async () => {
      try {
        setLoading(true);
        const p = await propostasService.buscarProposta(propostaId);
        if (cancel) return;
        setForm({
          ...p,
          desconto_valor:      String(p.desconto_valor      ?? '0'),
          desconto_percentual: String(p.desconto_percentual ?? '0'),
          valida_ate:          p.valida_ate || '',
          modelo:              p.modelo || 'calculadora',
          conteudo_md:         p.conteudo_md ?? '',
          investimento_valor:  p.investimento_valor ?? '',
          investimento_periodicidade: p.investimento_periodicidade || 'mensal',
          mostrar_custo_funcionario: !!p.mostrar_custo_funcionario,
        });
        setItens(p.itens || []);
      } catch (err) {
        showToast('error', 'Erro ao carregar proposta: ' + err.message);
      } finally { if (!cancel) setLoading(false); }
    })();
    return () => { cancel = true; };
  }, [open, propostaId, showToast]);

  const clientesFiltrados = (() => {
    const t = buscaCliente.trim().toLowerCase();
    if (!t) return clientes.slice(0, 30);
    return clientes.filter(c =>
      (c.nome || '').toLowerCase().includes(t)
      || (c.razao_social || '').toLowerCase().includes(t)
      || (c.cnpj || '').toLowerCase().includes(t)
    ).slice(0, 30);
  })();

  const servicosFiltrados = (() => {
    // Não sugere serviços que já estão na proposta (assim a busca serve
    // pra readicionar os que o usuário removeu).
    const jaNaProposta = new Set(itens.map(i => i.servico_id).filter(Boolean));
    const disponiveis = servicos.filter(s => !jaNaProposta.has(s.id));
    const t = buscaServico.trim().toLowerCase();
    if (!t) return disponiveis.slice(0, 30);
    return disponiveis.filter(s =>
      s.nome.toLowerCase().includes(t) || (s.descricao || '').toLowerCase().includes(t)
    ).slice(0, 30);
  })();

  const selecionarCliente = (c) => {
    setForm(f => ({
      ...f,
      cliente_id:    c.id,
      cliente_nome:  c.razao_social || c.nome,
      cliente_cnpj:  (c.cnpj || '').replace(/\D/g, ''),
      cliente_email: c.contato_email || '',
    }));
    setBuscaCliente('');
  };

  const adicionarServico = (s) => {
    setItens(prev => [...prev, servicoParaItem(s)]);
    setBuscaServico('');
  };

  const adicionarItemAvulso = () => {
    setItens(prev => [...prev, {
      servico_id: null, nome: 'Item personalizado', descricao: '',
      categoria: 'outro', periodicidade: 'mensal',
      tipo_valor: 'fixo', unidade: null,
      quantidade: 1, valor_unitario: 0,
    }]);
  };

  const atualizarItem = (idx, campo, valor) => {
    setItens(prev => prev.map((it, i) => i === idx ? { ...it, [campo]: valor } : it));
  };

  const removerItem = (idx) => {
    setItens(prev => prev.filter((_, i) => i !== idx));
  };

  const totais = propostasService.calcularTotais(
    itens, Number(form.desconto_valor || 0), Number(form.desconto_percentual || 0)
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    const ehConsultiva = form.modelo === 'consultiva';
    if (!ehConsultiva && itens.length === 0) {
      alert('Adicione pelo menos um item à proposta.');
      return;
    }
    if (ehConsultiva && !String(form.conteudo_md || '').trim()) {
      alert('Escreva o conteúdo da proposta (markdown).');
      return;
    }
    setSalvando(true);
    try {
      await propostasService.salvarProposta({
        ...form,
        desconto_valor:      parseFloat(form.desconto_valor)      || 0,
        desconto_percentual: parseFloat(form.desconto_percentual) || 0,
      }, ehConsultiva ? [] : itens);
      showToast('success', propostaId ? 'Proposta atualizada' : 'Proposta criada');
      onSaved();
    } catch (err) {
      showToast('error', err.message);
    } finally { setSalvando(false); }
  };

  return (
    <Modal
      open={open} onClose={onClose}
      title={propostaId ? 'Editar proposta' : 'Nova proposta'}
      size="xl"
      footer={(
        <div className="flex items-center justify-between gap-3 w-full">
          <div className="text-xs text-gray-500 dark:text-gray-400">
            {form.modelo === 'consultiva' ? (
              <span>Investimento: <span className="text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatCurrency(Number(form.investimento_valor) || 0)}</span>
                <span className="text-gray-400"> · {form.investimento_periodicidade === 'anual' ? '/ano' : form.investimento_periodicidade === 'unico' ? 'único' : '/mês'}</span>
              </span>
            ) : (<>
              Subtotal: <span className="font-semibold text-gray-700 dark:text-gray-200 tabular-nums">{formatCurrency(totais.subtotal)}</span>
              {totais.desconto > 0 && <> · Desconto: <span className="text-rose-600 dark:text-rose-400 tabular-nums">−{formatCurrency(totais.desconto)}</span></>}
              <span className="ml-2">Total: <span className="text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatCurrency(totais.total)}</span></span>
            </>)}
          </div>
          <div className="flex items-center gap-3">
            {propostaId && (
              <button type="button" onClick={() => onConverter?.(propostaId)} disabled={salvando}
                className="flex items-center gap-2 rounded-lg border border-violet-300 dark:border-violet-500/40 bg-violet-50 dark:bg-violet-500/10 px-4 py-2.5 text-sm font-medium text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-500/20 transition-colors disabled:opacity-50">
                <Receipt className="h-4 w-4" /> Converter em contrato
              </button>
            )}
            <button type="button" onClick={onClose}
              className="rounded-lg px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/[0.06] transition-colors">
              Cancelar
            </button>
            <button type="submit" form="form-proposta" disabled={salvando}
              className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors disabled:opacity-50">
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
              {propostaId ? 'Salvar alterações' : 'Criar proposta'}
            </button>
          </div>
        </div>
      )}
    >
      {loading ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-blue-500" />
        </div>
      ) : (
        <form id="form-proposta" onSubmit={handleSubmit} className="space-y-5">
          {/* Cliente */}
          <div className="rounded-xl border border-blue-100 dark:border-blue-500/20 bg-blue-50/40 dark:bg-blue-500/[0.08] p-3">
            <div className="flex items-center justify-between gap-3 mb-2">
              <h4 className="text-[11px] font-semibold text-blue-700 dark:text-blue-300 uppercase tracking-wider flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5" /> Cliente / Prospect
              </h4>
              {form.cliente_id && (
                <button type="button"
                  onClick={() => setForm(f => ({ ...f, cliente_id: '', cliente_nome: '', cliente_cnpj: '', cliente_email: '' }))}
                  className="text-[11px] text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 font-medium">Limpar</button>
              )}
            </div>
            {form.cliente_id ? (
              <div className="bg-white dark:bg-slate-800 rounded-lg border border-blue-200 dark:border-blue-500/30 px-3 py-2">
                <p className="text-[13px] font-semibold text-gray-900 dark:text-gray-100">{form.cliente_nome}</p>
                <div className="flex items-center gap-3 text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                  {form.cliente_cnpj && <span className="font-mono">CNPJ {form.cliente_cnpj}</span>}
                  {form.cliente_email && <span>· {form.cliente_email}</span>}
                </div>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400 dark:text-gray-500 pointer-events-none" />
                  <input type="text" value={buscaCliente} onChange={e => setBuscaCliente(e.target.value)}
                    placeholder="Buscar cliente cadastrado…"
                    className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 pl-9 pr-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
                </div>
                {buscaCliente && clientesFiltrados.length > 0 && (
                  <div className="mt-2 max-h-48 overflow-y-auto bg-white dark:bg-slate-800 rounded-lg border border-gray-200 dark:border-white/10 divide-y divide-gray-100 dark:divide-white/5">
                    {clientesFiltrados.map(c => (
                      <button key={c.id} type="button" onClick={() => selecionarCliente(c)}
                        className="w-full text-left px-3 py-2 hover:bg-blue-50 dark:hover:bg-blue-500/15 transition-colors">
                        <p className="text-[13px] font-medium text-gray-800 dark:text-gray-200">{c.razao_social || c.nome}</p>
                        <div className="flex items-center gap-2 text-[10.5px] text-gray-500 dark:text-gray-400 mt-0.5">
                          {c.cnpj && <span className="font-mono">CNPJ {c.cnpj}</span>}
                          {c.cidade && <span>· {c.cidade}/{c.estado}</span>}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                <p className="text-[10.5px] text-gray-500 dark:text-gray-400 mt-1.5">
                  Ou preencha os campos abaixo manualmente (prospect).
                </p>
              </>
            )}
            <div className="grid grid-cols-2 gap-3 mt-2">
              <div className="col-span-2">
                <input type="text" required value={form.cliente_nome}
                  onChange={e => setForm(f => ({ ...f, cliente_nome: e.target.value }))}
                  placeholder="Nome / Razão Social *"
                  className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 px-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
              </div>
              <input type="text" value={form.cliente_cnpj}
                onChange={e => setForm(f => ({ ...f, cliente_cnpj: e.target.value }))}
                placeholder="CNPJ"
                className="h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 px-3 text-sm font-mono focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
              <input type="email" value={form.cliente_email}
                onChange={e => setForm(f => ({ ...f, cliente_email: e.target.value }))}
                placeholder="Email"
                className="h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 px-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
            </div>
          </div>

          {/* Informações da proposta */}
          <div>
            <h4 className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Proposta</h4>
            <div className="space-y-3">
              {/* Modelo da proposta */}
              <div className="inline-flex rounded-lg bg-gray-100 dark:bg-white/5 p-0.5">
                {[
                  { k: 'calculadora', label: 'Calculadora', hint: 'menu de serviços interativo' },
                  { k: 'consultiva', label: 'Consultiva', hint: 'documento + investimento' },
                ].map(m => (
                  <button key={m.k} type="button" title={m.hint}
                    onClick={() => setForm(f => ({ ...f, modelo: m.k }))}
                    className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      form.modelo === m.k ? 'bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400'
                    }`}>{m.label}</button>
                ))}
              </div>
              <input type="text" required value={form.titulo}
                onChange={e => setForm(f => ({ ...f, titulo: e.target.value }))}
                placeholder="Título *"
                className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 px-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
              <textarea rows={2} value={form.descricao || ''}
                onChange={e => setForm(f => ({ ...f, descricao: e.target.value }))}
                placeholder="Descrição (aparece na proposta enviada)"
                className="w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 px-3 py-2 text-sm resize-none focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Data *</label>
                  <input type="date" required value={form.data_proposta}
                    onChange={e => setForm(f => ({ ...f, data_proposta: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Válida até</label>
                  <input type="date" value={form.valida_ate || ''}
                    onChange={e => setForm(f => ({ ...f, valida_ate: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
                </div>
              </div>
            </div>
          </div>

          {/* Consultiva: conteúdo em markdown + investimento */}
          {form.modelo === 'consultiva' && (
            <>
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Conteúdo (markdown)</h4>
                  <span className="text-[10px] text-gray-400"># título · ## subtítulo · **negrito** · - lista · [link](url)</span>
                </div>
                <textarea rows={14} value={form.conteudo_md || ''}
                  onChange={e => setForm(f => ({ ...f, conteudo_md: e.target.value }))}
                  placeholder={'# Apresentação\n\nTexto...\n\n## Escopo\n- item 1\n- item 2\n\n## Objetivo\n\n...'}
                  className="w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 px-3 py-2 text-[12.5px] font-mono leading-relaxed resize-y focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
              </div>
              <div>
                <h4 className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Investimento</h4>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Valor (R$)</label>
                    <input type="number" step="0.01" value={form.investimento_valor}
                      onChange={e => setForm(f => ({ ...f, investimento_valor: e.target.value }))}
                      placeholder="0,00"
                      className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-3 text-sm tabular-nums focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Periodicidade</label>
                    <select value={form.investimento_periodicidade}
                      onChange={e => setForm(f => ({ ...f, investimento_periodicidade: e.target.value }))}
                      className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40">
                      <option value="mensal">Mensal</option>
                      <option value="anual">Anual</option>
                      <option value="unico">Pagamento único</option>
                    </select>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Itens (modo calculadora) */}
          {form.modelo === 'calculadora' && (<>
          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Itens da proposta</h4>
              <button type="button" onClick={adicionarItemAvulso}
                className="text-[11px] font-medium text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200">
                + Item avulso
              </button>
            </div>

            {/* Picker de serviços do catálogo */}
            <div className="rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50/50 dark:bg-white/[0.03] p-3 mb-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400 dark:text-gray-500 pointer-events-none" />
                <input type="text" value={buscaServico} onChange={e => setBuscaServico(e.target.value)}
                  placeholder="Adicionar serviço do catálogo (buscar por nome ou descrição…)"
                  className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 pl-9 pr-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
              </div>
              {buscaServico && servicosFiltrados.length > 0 && (
                <div className="mt-2 max-h-48 overflow-y-auto bg-white dark:bg-slate-800 rounded-lg border border-gray-200 dark:border-white/10 divide-y divide-gray-100 dark:divide-white/5">
                  {servicosFiltrados.map(s => (
                    <button key={s.id} type="button" onClick={() => adicionarServico(s)}
                      className="w-full text-left px-3 py-2 hover:bg-blue-50 dark:hover:bg-blue-500/15 transition-colors">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-gray-800 dark:text-gray-200 truncate">{s.nome}</p>
                          {s.descricao && <p className="text-[10.5px] text-gray-500 dark:text-gray-400 truncate">{s.descricao}</p>}
                        </div>
                        <span className="text-[12px] font-semibold text-gray-900 dark:text-gray-100 tabular-nums flex-shrink-0">
                          {formatCurrency(Number(s.valor || 0))}
                          {s.tipo_valor === 'unitario' && (
                            <span className="ml-0.5 text-[10px] font-normal text-gray-400 dark:text-gray-500">/ {s.unidade || 'un'}</span>
                          )}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Lista de itens adicionados */}
            {itens.length === 0 ? (
              <div className="rounded-lg border border-dashed border-gray-300 dark:border-white/15 px-4 py-8 text-center">
                <FileText className="h-8 w-8 text-gray-300 dark:text-white/20 mx-auto mb-2" />
                <p className="text-xs text-gray-500 dark:text-gray-400">Nenhum item ainda. Use a busca acima pra adicionar serviços do catálogo.</p>
              </div>
            ) : (
              <div className="rounded-lg border border-gray-200 dark:border-white/10 overflow-hidden">
                {agruparItensPorCategoria(itens).map((g) => (
                  <div key={g.cat} className="border-t first:border-t-0 border-gray-200 dark:border-white/10">
                    <div className="px-3 py-1.5 bg-gray-50 dark:bg-white/[0.04] flex items-center gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">{g.label}</span>
                      <span className="text-[10px] text-gray-400">· {g.linhas.length}</span>
                    </div>
                    <div className="divide-y divide-gray-100 dark:divide-white/5">
                {g.linhas.map(({ it, idx }) => (
                  <div key={idx} className="p-3 hover:bg-gray-50/50 dark:hover:bg-white/[0.03]">
                    <div className="grid grid-cols-12 gap-3 items-start">
                      <div className="col-span-5">
                        <input type="text" value={it.nome}
                          onChange={e => atualizarItem(idx, 'nome', e.target.value)}
                          className="w-full h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2.5 text-sm font-medium focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
                        <input type="text" value={it.descricao || ''}
                          onChange={e => atualizarItem(idx, 'descricao', e.target.value)}
                          placeholder="Descrição do item"
                          className="w-full mt-1.5 h-8 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 px-2.5 text-xs focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] font-medium text-gray-500 dark:text-gray-400 mb-1">
                          {it.tipo_valor === 'unitario'
                            ? `Qtd (${it.unidade || 'un'})`
                            : 'Qtd'}
                        </label>
                        <input type="number" step="0.01" value={it.quantidade}
                          onChange={e => atualizarItem(idx, 'quantidade', e.target.value)}
                          className="w-full h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2.5 text-sm tabular-nums focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] font-medium text-gray-500 dark:text-gray-400 mb-1">
                          {it.tipo_valor === 'unitario'
                            ? `Valor por ${it.unidade || 'un'}`
                            : 'Valor unit. (R$)'}
                        </label>
                        <input type="number" step="0.01" value={it.valor_unitario}
                          onChange={e => atualizarItem(idx, 'valor_unitario', e.target.value)}
                          className="w-full h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2.5 text-sm tabular-nums focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
                      </div>
                      <div className="col-span-2 text-right pt-5">
                        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 tabular-nums">
                          {formatCurrency((Number(it.quantidade) || 0) * (Number(it.valor_unitario) || 0))}
                        </p>
                      </div>
                      <div className="col-span-1 flex justify-end pt-5">
                        <button type="button" onClick={() => removerItem(idx)}
                          className="rounded-md p-1.5 text-gray-400 dark:text-gray-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/15 transition-colors" title="Remover">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Desconto */}
          <div>
            <h4 className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Desconto (opcional)</h4>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Valor (R$)</label>
                <input type="number" step="0.01" value={form.desconto_valor}
                  onChange={e => setForm(f => ({ ...f, desconto_valor: e.target.value, desconto_percentual: '0' }))}
                  className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-3 text-sm tabular-nums focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Percentual (%)</label>
                <input type="number" step="0.01" value={form.desconto_percentual}
                  onChange={e => setForm(f => ({ ...f, desconto_percentual: e.target.value, desconto_valor: '0' }))}
                  className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-3 text-sm tabular-nums focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
              </div>
            </div>
            <p className="text-[10.5px] text-gray-400 dark:text-gray-500 mt-1">Use só um dos dois — o que preencher zera o outro.</p>
          </div>

          {/* Argumento de venda: custo mensal de um funcionário */}
          <label className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${
            form.mostrar_custo_funcionario
              ? 'border-teal-200 bg-teal-50/60 dark:border-teal-800 dark:bg-teal-900/20'
              : 'border-gray-200 dark:border-white/10'}`}>
            <input type="checkbox" checked={!!form.mostrar_custo_funcionario}
              onChange={e => setForm(f => ({ ...f, mostrar_custo_funcionario: e.target.checked }))}
              className="mt-0.5 h-4 w-4 rounded border-gray-300 text-teal-600 focus:ring-teal-400" />
            <span className="text-sm text-gray-700 dark:text-gray-300">
              <span className="font-medium">Mostrar o custo mensal de um funcionário</span>
              <span className="block text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                Compara o valor da proposta com quanto custa um empregado do posto (salário + encargos + benefícios + provisões).
                O cliente pode trocar o salário na página. Parâmetros em “Custo do funcionário”.
              </span>
            </span>
          </label>
          </>)}

          {/* Observações */}
          <div>
            <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Observações (internas)</label>
            <textarea rows={2} value={form.observacoes || ''}
              onChange={e => setForm(f => ({ ...f, observacoes: e.target.value }))}
              placeholder="Notas internas (não aparecem na proposta)"
              className="w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 px-3 py-2 text-sm resize-none focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
          </div>
        </form>
      )}
    </Modal>
  );
}

// ─── Parâmetros do argumento "custo mensal de um funcionário" ─────
// Configuração GERAL (uma linha) usada por todas as propostas que ligam o
// argumento. Prévia ao vivo: salário mínimo e um salário de conferência
// (R$ 2.000 = planilha de referência → R$ 4.992,21).
const CAMPOS_CUSTO = [
  { k: 'salario_minimo',     rot: 'Salário mínimo (valor inicial)', suf: 'R$' },
  { k: 'pct_periculosidade', rot: 'Periculosidade',                 suf: '%' },
  { k: 'pct_assiduidade',    rot: 'Assiduidade',                    suf: '%' },
  { k: 'pct_inss_empresa',   rot: 'INSS da empresa',                suf: '%' },
  { k: 'pct_fgts',           rot: 'FGTS',                           suf: '%' },
  { k: 'pct_rat',            rot: 'RAT',                            suf: '%' },
  { k: 'pct_terceiros',      rot: 'Terceiros',                      suf: '%' },
  { k: 'vt_unidades',        rot: 'Vale-transporte (passagens/mês)', suf: 'un.' },
  { k: 'vt_valor_unitario',  rot: 'Valor da passagem',              suf: 'R$' },
  { k: 'pct_desconto_vt',    rot: 'Desconto do VT no salário',      suf: '%' },
  { k: 'valor_alimentacao',  rot: 'Ticket alimentação (mês)',       suf: 'R$' },
];

function ModalCustoFuncionario({ open, onClose, showToast }) {
  const [form, setForm] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [salarioTeste, setSalarioTeste] = useState('2000');

  // Carrega só ao ABRIR (callbacks do pai mudam a cada render — via ref, para
  // não recarregar e apagar o que está sendo digitado).
  const cbRef = useRef({ showToast, onClose });
  cbRef.current = { showToast, onClose };
  useEffect(() => {
    if (!open) return;
    setForm(null);
    propostasService.buscarParamsCustoFuncionario()
      .then(p => setForm(p || {}))
      .catch(e => { cbRef.current.showToast('error', 'Erro ao carregar parâmetros: ' + e.message); cbRef.current.onClose(); });
  }, [open]);

  const custoMinimo = form ? calcularCustoFuncionario(form.salario_minimo, form) : null;
  const custoTeste = form ? calcularCustoFuncionario(Number(salarioTeste) || 0, form) : null;

  const salvar = async () => {
    setSalvando(true);
    try {
      await propostasService.salvarParamsCustoFuncionario(form);
      showToast('success', 'Parâmetros do custo do funcionário salvos');
      onClose();
    } catch (e) { showToast('error', 'Erro ao salvar: ' + e.message); }
    finally { setSalvando(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title="Custo mensal de um funcionário" size="lg"
      footer={(
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-gray-600 hover:bg-gray-100">Cancelar</button>
          <button onClick={salvar} disabled={!form || salvando}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
            {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Salvar
          </button>
        </div>
      )}>
      {!form ? (
        <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-blue-500" /></div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-gray-500">
            Valores usados em todas as propostas com o argumento ligado. Periculosidade, assiduidade, RAT e Terceiros
            incidem sobre o salário; INSS da empresa e FGTS sobre salário + adicionais; 13º e férias são provisionados.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {CAMPOS_CUSTO.map(c => (
              <div key={c.k}>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">{c.rot}</label>
                <div className="flex items-center h-9 rounded-lg border border-gray-200 px-2 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100">
                  {c.suf === 'R$' && <span className="text-xs text-gray-400 mr-1">R$</span>}
                  <input type="number" step="0.01" value={form[c.k] ?? ''}
                    onChange={e => setForm(f => ({ ...f, [c.k]: e.target.value }))}
                    className="w-full bg-transparent text-sm tabular-nums outline-none" />
                  {c.suf !== 'R$' && <span className="text-xs text-gray-400 ml-1">{c.suf}</span>}
                </div>
              </div>
            ))}
          </div>

          {/* Prévia */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg bg-teal-50 border border-teal-100 p-3">
              <p className="text-[11px] text-teal-700">Com o salário mínimo ({formatCurrency(Number(form.salario_minimo) || 0)})</p>
              <p className="text-lg font-bold text-teal-800 tabular-nums">{formatCurrency(custoMinimo.total)}<span className="text-xs font-medium"> /mês</span></p>
            </div>
            <div className="rounded-lg bg-gray-50 border border-gray-200 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-gray-600">
                Conferência com salário de R$
                <input type="number" value={salarioTeste} onChange={e => setSalarioTeste(e.target.value)}
                  className="w-20 h-6 rounded border border-gray-200 px-1 text-[11px] tabular-nums" />
              </div>
              <p className="text-lg font-bold text-gray-800 tabular-nums">{formatCurrency(custoTeste.total)}<span className="text-xs font-medium"> /mês</span></p>
            </div>
          </div>
          <div className="rounded-lg border border-gray-100 divide-y divide-gray-100">
            {custoMinimo.grupos.map(g => (
              <div key={g.rotulo} className="flex items-baseline justify-between gap-3 px-3 py-2">
                <div>
                  <p className="text-xs font-medium text-gray-800">{g.rotulo}</p>
                  <p className="text-[10.5px] text-gray-400">{g.detalhe}</p>
                </div>
                <span className="text-xs font-semibold text-gray-800 tabular-nums">{formatCurrency(g.valor)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
