// Página cliente: lista de pendências CCI → cliente (Webposto e Autosystem).
// Mostra as pendências abertas para esse usuário (dentro da janela de
// tempo) + as finalizadas dos últimos 90 dias, em cards compactos, filtrados
// por pills roláveis — situação e prioridade (padrão: não
// respondidas). Tocar no card abre a conversa num modal (bottom sheet no
// celular), onde o cliente responde. `?pendencia=<id>` (link da notificação)
// já abre a pendência.

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Loader2, AlertCircle, MessageSquare, Send,
  ChevronRight, CheckCircle2, Calendar, Paperclip,
} from 'lucide-react';
import PageHeader from '../../../components/ui/PageHeader';
import FiltrosFlutuantes from '../../../components/ui/FiltrosFlutuantes';
import Modal from '../../../components/ui/Modal';
import Toast from '../../../components/ui/Toast';
import ConversaPendencia from '../../../components/pendencias/ConversaPendencia';
import ControleTamanhoTexto from '../../../components/ui/ControleTamanhoTexto';
import { ListaAnexos } from '../../../components/pendencias/AnexosPendencia';
import { useClienteSession } from '../../../hooks/useAuth';
import { useAtualizacaoAutomatica } from '../../../hooks/useAtualizacaoAutomatica';
import * as svc from '../../../services/pendenciasService';

const COR_PRIO = {
  alta:  { bg: 'bg-rose-50',    border: 'border-rose-200',    text: 'text-rose-700',    chip: 'bg-rose-500'    },
  media: { bg: 'bg-amber-50',   border: 'border-amber-200',   text: 'text-amber-700',   chip: 'bg-amber-500'   },
  baixa: { bg: 'bg-emerald-50', border: 'border-emerald-200', text: 'text-emerald-700', chip: 'bg-emerald-500' },
};
const PRIO_LABEL = { alta: 'Alta', media: 'Média', baixa: 'Baixa' };

// Pills de filtro: linha 1 = situação, linha 2 = prioridade (combinam).
// O 1º item de cada linha é o padrão ao abrir a página.
const FILTROS_STATUS = [
  { k: 'nao_respondidas', label: 'Não respondidas', dot: 'bg-amber-500',   ativo: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',         fn: p => svc.aguardandoCliente(p) },
  { k: 'respondidas',     label: 'Respondidas',     dot: 'bg-blue-500',    ativo: 'bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300',             fn: p => p.status === 'aberta' && !svc.aguardandoCliente(p) },
  { k: 'finalizadas',     label: 'Finalizadas',     dot: 'bg-emerald-500', ativo: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300', fn: p => p.status === 'resolvida' },
];
const FILTROS_PRIO = [
  { k: 'todas', label: 'Todas',  dot: 'bg-gray-400',    ativo: 'bg-gray-100 text-gray-800 dark:bg-white/10 dark:text-gray-100',               fn: () => true },
  { k: 'alta',  label: 'Alta',   dot: 'bg-rose-500',    ativo: 'bg-rose-50 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300',             fn: p => p.prioridade === 'alta' },
  { k: 'media', label: 'Média',  dot: 'bg-amber-400',   ativo: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',         fn: p => p.prioridade === 'media' },
  { k: 'baixa', label: 'Baixa',  dot: 'bg-emerald-400', ativo: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300', fn: p => p.prioridade === 'baixa' },
];
const VAZIO_FILTRO = {
  nao_respondidas: 'Nenhuma pendência aguardando sua resposta.',
  respondidas: 'Nenhuma pendência respondida aguardando a CCI.',
  finalizadas: 'Nenhuma pendência finalizada nos últimos 90 dias.',
};

// Linha de pills rolável na horizontal (arrasta com o dedo; a tocada centraliza)
function LinhaPills({ itens, valor, onChange, contagens, pequena = false, className = '' }) {
  return (
    <div className={`-mx-4 px-4 sm:mx-0 sm:px-0 scroll-px-4 flex gap-2 overflow-x-auto snap-x pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}>
      {itens.map(f => {
        const ativo = valor === f.k;
        return (
          <button key={f.k}
            onClick={e => { onChange(f.k); e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); }}
            className={`snap-start flex-shrink-0 flex items-center gap-1.5 pl-3 pr-1.5 ${pequena ? 'h-8 text-[12px]' : 'h-9 text-[12.5px]'} rounded-full border font-medium whitespace-nowrap transition-colors ${
              ativo
                ? `${f.ativo} border-current/30`
                : 'bg-white dark:bg-slate-900 border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-300 hover:bg-gray-50 active:bg-gray-100 dark:active:bg-white/[0.08]'
            }`}>
            <span className={`h-2 w-2 rounded-full ${f.dot} flex-shrink-0`} />
            <span>{f.label}</span>
            <span className={`min-w-[22px] ${pequena ? 'h-5 text-[11px]' : 'h-6 text-[11.5px]'} px-1.5 rounded-full grid place-items-center font-mono font-bold tabular-nums ${
              ativo ? 'bg-white/70 dark:bg-black/20' : 'bg-gray-100 dark:bg-white/[0.06]'
            }`}>{contagens[f.k] || 0}</span>
          </button>
        );
      })}
    </div>
  );
}

export default function ClientePendencias() {
  const session = useClienteSession();
  const usuarioCliente = session?.usuario;
  // Rede (Webposto ou Autosystem) + TODAS as empresas vinculadas ao usuário —
  // pendências direcionadas a qualquer uma delas devem aparecer.
  const escopo = useMemo(() => svc.escopoDaSessao(session),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session?.usuario?.id, session?.chaveApi?.id, session?.asRede?.id, (session?.clientesRede || []).map(c => c.id).join(',')]);
  const temEscopo = !!(escopo.chaveApiId || escopo.asRedeId || escopo.clientesIds.length);
  const [params, setParams] = useSearchParams();
  const pendenciaLink = params.get('pendencia');

  const [pendencias, setPendencias] = useState([]);
  const [respostasPorPend, setRespostasPorPend] = useState({}); // pendId → array
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState(null);
  const [toast, setToast] = useState(null);
  const [filtro, setFiltro] = useState(FILTROS_STATUS[0].k);
  const [filtroPrio, setFiltroPrio] = useState(FILTROS_PRIO[0].k);
  const [abertaId, setAbertaId] = useState(null); // pendência aberta no modal
  const [textosResposta, setTextosResposta] = useState({}); // pendId → string
  const [enviando, setEnviando] = useState(null);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // silencioso = recarga do tempo real (sem trocar a lista pelo "Carregando")
  const carregar = useCallback(async ({ silencioso = false } = {}) => {
    if (!temEscopo) { setLoading(false); return; }
    if (!silencioso) { setLoading(true); setErro(null); }
    try {
      const [lista, finalizadas] = await Promise.all([
        svc.listarAbertasCliente(escopo),
        svc.listarFinalizadasCliente(escopo).catch(() => []),
      ]);
      // Pré-carrega respostas das abertas pra contar/listar (finalizadas: ao abrir)
      const respostas = {};
      await Promise.all(lista.map(async p => {
        try { respostas[p.id] = await svc.listarRespostas(p.id); }
        catch { respostas[p.id] = []; }
      }));
      setPendencias([...lista, ...finalizadas]);
      setRespostasPorPend(prev => ({ ...prev, ...respostas }));
    } catch (err) { if (!silencioso) setErro(err.message); }
    finally { if (!silencioso) setLoading(false); }
  }, [escopo, temEscopo]);

  useEffect(() => { carregar(); }, [carregar]);

  // Tempo real: pendência nova ou resposta da CCI aparecem sem recarregar
  const recarregarSilencioso = useCallback(() => carregar({ silencioso: true }), [carregar]);
  useAtualizacaoAutomatica({
    canal: `pendencias-cliente:${escopo.usuarioId || 'x'}`,
    tabelas: [{ table: 'cci_pendencias' }, { table: 'cci_pendencia_resposta' }, { table: 'cci_pendencia_anexo' }],
    recarregar: recarregarSilencioso,
    ativo: temEscopo,
  });

  // Veio do link da notificação: abre a pendência direto no modal
  useEffect(() => {
    if (!pendenciaLink || loading) return;
    if (pendencias.some(p => p.id === pendenciaLink)) setAbertaId(pendenciaLink);
    setParams(p => { p.delete('pendencia'); return p; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendenciaLink, loading]);

  const fStatus = FILTROS_STATUS.find(f => f.k === filtro) || FILTROS_STATUS[0];
  const fPrio = FILTROS_PRIO.find(f => f.k === filtroPrio) || FILTROS_PRIO[0];
  const contagensStatus = useMemo(() => Object.fromEntries(
    FILTROS_STATUS.map(f => [f.k, pendencias.filter(f.fn).length]),
  ), [pendencias]);
  // Contagem por prioridade dentro da situação escolhida
  const contagensPrio = useMemo(() => {
    const base = pendencias.filter(fStatus.fn);
    return Object.fromEntries(FILTROS_PRIO.map(f => [f.k, base.filter(f.fn).length]));
  }, [pendencias, fStatus]);
  const visiveis = useMemo(() => pendencias.filter(p => fStatus.fn(p) && fPrio.fn(p)), [pendencias, fStatus, fPrio]);
  const aberta = pendencias.find(p => p.id === abertaId) || null;

  // Finalizadas não pré-carregam a conversa: busca ao abrir
  useEffect(() => {
    if (!abertaId || respostasPorPend[abertaId]) return;
    let vivo = true;
    svc.listarRespostas(abertaId)
      .then(rs => { if (vivo) setRespostasPorPend(prev => ({ ...prev, [abertaId]: rs })); })
      .catch(() => { if (vivo) setRespostasPorPend(prev => ({ ...prev, [abertaId]: [] })); });
    return () => { vivo = false; };
  }, [abertaId, respostasPorPend]);

  const enviarResposta = async (pendencia) => {
    const texto = (textosResposta[pendencia.id] || '').trim();
    if (!texto) return;
    setEnviando(pendencia.id);
    try {
      await svc.adicionarResposta({
        pendenciaId: pendencia.id,
        autorTipo: 'cliente',
        autorId: usuarioCliente?.id,
        autorNome: usuarioCliente?.nome,
        texto,
      });
      const rs = await svc.listarRespostas(pendencia.id);
      setRespostasPorPend(prev => ({ ...prev, [pendencia.id]: rs }));
      setTextosResposta(prev => ({ ...prev, [pendencia.id]: '' }));
      setPendencias(prev => prev.map(x => x.id === pendencia.id ? { ...x, ultima_resposta_tipo: 'cliente' } : x));
      setToast({ type: 'success', message: 'Resposta enviada. A CCI foi avisada.' });
    } catch (err) { setToast({ type: 'error', message: err.message }); }
    finally { setEnviando(null); }
  };

  return (
    <div>
      <PageHeader title="Pendências" description="Assuntos que precisam da sua atenção" />

      {/* Filtros — situação (linha 1) e prioridade (linha 2), roláveis na horizontal */}
      <FiltrosFlutuantes className="mb-3" ativos={(filtro !== FILTROS_STATUS[0].k ? 1 : 0) + (filtroPrio !== FILTROS_PRIO[0].k ? 1 : 0)}>
      <LinhaPills itens={FILTROS_STATUS} valor={filtro} onChange={setFiltro} contagens={contagensStatus} className="mb-1.5" />
      <LinhaPills itens={FILTROS_PRIO} valor={filtroPrio} onChange={setFiltroPrio} contagens={contagensPrio} pequena />
      </FiltrosFlutuantes>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-gray-500 gap-2">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          <span className="text-sm">Carregando pendências...</span>
        </div>
      ) : erro ? (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
          <p className="text-sm text-red-800">{erro}</p>
        </div>
      ) : visiveis.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-white/10 rounded-2xl p-10 text-center">
          <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto mb-3" />
          <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">
            {pendencias.length === 0 ? 'Nenhuma pendência ativa' : (filtroPrio === 'todas' && VAZIO_FILTRO[filtro]) || 'Nenhuma pendência neste filtro.'}
          </p>
          <p className="text-xs text-gray-500 mt-1">
            {pendencias.length === 0
              ? 'Tudo certo por aqui. A CCI te avisa por aqui quando houver algo novo.'
              : 'Use os filtros acima para ver as demais.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {visiveis.map(p => {
            const cor = COR_PRIO[p.prioridade] || COR_PRIO.media;
            const respostas = respostasPorPend[p.id] || [];
            const aguardaVoce = svc.aguardandoCliente(p);
            const finalizada = p.status === 'resolvida';
            const nAnexos = svc.anexosDaPendencia(p).length;
            return (
              <button key={p.id} id={`pendencia-${p.id}`} onClick={() => setAbertaId(p.id)}
                className={`w-full bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-white/10 border-l-4 ${aguardaVoce ? 'border-l-amber-400' : finalizada ? 'border-l-emerald-400' : 'border-l-blue-400'} px-3 py-2.5 flex items-center gap-3 text-left hover:bg-gray-50/60 active:bg-gray-50 dark:active:bg-white/[0.04] transition-colors`}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${cor.chip} flex-shrink-0`} title={`Prioridade ${PRIO_LABEL[p.prioridade] || ''}`} />
                    <h3 className="text-[13px] font-semibold text-gray-900 dark:text-gray-100 truncate flex-1 min-w-0">{p.titulo}</h3>
                    {aguardaVoce && (
                      <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 flex-shrink-0">Responder</span>
                    )}
                  </div>
                  {p.descricao && (
                    <p className="text-[12px] text-gray-500 dark:text-gray-400 truncate mt-0.5 pl-4">{p.descricao}</p>
                  )}
                  <div className="flex items-center gap-2.5 text-[10.5px] text-gray-400 mt-1 pl-4">
                    <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" /> {svc.fmtDataHora(finalizada ? (p.resolvida_em || p.criada_em) : p.criada_em)}</span>
                    {respostas.length > 0 && <span className="inline-flex items-center gap-1"><MessageSquare className="h-3 w-3" /> {respostas.length}</span>}
                    {nAnexos > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="h-3 w-3" /> {nAnexos}</span>}
                    {p.mostrar_ate && !finalizada && <span className="text-amber-700 dark:text-amber-400 truncate">⏳ até {svc.fmtDataHora(p.mostrar_ate)}</span>}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-gray-300 flex-shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {/* Conversa da pendência */}
      <Modal open={!!aberta} onClose={() => setAbertaId(null)} title={aberta?.titulo || ''} size="lg"
        footer={aberta && aberta.status !== 'resolvida' && (
          <div className="flex gap-2">
            <textarea
              value={textosResposta[aberta.id] || ''}
              onChange={e => setTextosResposta(prev => ({ ...prev, [aberta.id]: e.target.value }))}
              placeholder="Sua resposta..."
              rows={2}
              onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) enviarResposta(aberta); }}
              className="flex-1 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-3 py-2 texto-leitura focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 resize-none" />
            <button onClick={() => enviarResposta(aberta)}
              disabled={enviando === aberta.id || !(textosResposta[aberta.id] || '').trim()}
              aria-label="Enviar resposta"
              className="inline-flex items-center justify-center rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 h-12 w-12 flex-shrink-0 self-end text-white">
              {enviando === aberta.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </div>
        )}>
        {aberta && (() => {
          const cor = COR_PRIO[aberta.prioridade] || COR_PRIO.media;
          const aguardaVoce = svc.aguardandoCliente(aberta);
          const anexos = svc.anexosDaPendencia(aberta);
          const respostas = respostasPorPend[aberta.id] || [];
          return (
            <div className="space-y-3">
              <div className="flex items-center gap-2 flex-wrap text-[10.5px]">
                <span className={`inline-flex items-center font-bold uppercase tracking-wider px-2 py-0.5 rounded ${cor.bg} ${cor.text}`}>
                  {PRIO_LABEL[aberta.prioridade]}
                </span>
                {aberta.status === 'resolvida' ? (
                  <span className="inline-flex items-center gap-1 font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" /> Finalizada{aberta.resolvida_em ? ` em ${svc.fmtDataHora(aberta.resolvida_em)}` : ''}
                  </span>
                ) : (
                  <span className={`inline-flex items-center font-semibold px-1.5 py-0.5 rounded ${aguardaVoce ? 'bg-amber-100 text-amber-800' : 'bg-blue-50 text-blue-700'}`}>
                    {aguardaVoce ? 'Aguardando sua resposta' : 'Respondida · aguardando a CCI'}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-gray-500">
                  <Calendar className="h-3 w-3" /> criada {svc.fmtDataHora(aberta.criada_em)}
                </span>
                {aberta.mostrar_ate && aberta.status !== 'resolvida' && (
                  <span className="text-amber-700 dark:text-amber-400">⏳ resolver até {svc.fmtDataHora(aberta.mostrar_ate)}</span>
                )}
                {/* Acessibilidade: aumenta a descrição, as mensagens e o campo de resposta */}
                <ControleTamanhoTexto className="ml-auto" />
              </div>
              {aberta.descricao && (
                <p className="texto-leitura text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words">{aberta.descricao}</p>
              )}
              {anexos.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-gray-500">Anexos da CCI</p>
                  <ListaAnexos anexos={anexos} />
                </div>
              )}
              <div className="border-t border-gray-100 dark:border-white/10 pt-3">
                <ConversaPendencia respostas={respostas} lado="cliente"
                  vazio={aberta.status === 'resolvida' ? 'Sem mensagens.' : 'Nenhuma mensagem ainda. Escreva sua resposta abaixo.'} />
              </div>
            </div>
          );
        })()}
      </Modal>

      <Toast show={!!toast} type={toast?.type} message={toast?.message} onClose={() => setToast(null)} />
    </div>
  );
}
