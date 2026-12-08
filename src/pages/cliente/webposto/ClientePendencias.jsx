// Página cliente: lista de pendências CCI → cliente (Webposto e Autosystem).
// Mostra todas as pendências abertas para esse usuário (dentro da janela de
// tempo). Cliente pode responder em cada uma. Histórico fica visível.
// `?pendencia=<id>` (link da notificação) já abre a pendência.

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Loader2, AlertCircle, MessageSquare, Send,
  ChevronDown, ChevronRight, CheckCircle2, Calendar, Paperclip,
} from 'lucide-react';
import PageHeader from '../../../components/ui/PageHeader';
import Toast from '../../../components/ui/Toast';
import ConversaPendencia from '../../../components/pendencias/ConversaPendencia';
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
  const [expandidas, setExpandidas] = useState(() => new Set());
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
      const lista = await svc.listarAbertasCliente(escopo);
      // Pré-carrega respostas pra contar/listar
      const respostas = {};
      await Promise.all(lista.map(async p => {
        try { respostas[p.id] = await svc.listarRespostas(p.id); }
        catch { respostas[p.id] = []; }
      }));
      setPendencias(lista);
      setRespostasPorPend(respostas);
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

  // Veio do link da notificação: abre a pendência e rola até ela
  useEffect(() => {
    if (!pendenciaLink || loading) return;
    if (pendencias.some(p => p.id === pendenciaLink)) {
      setExpandidas(prev => new Set(prev).add(pendenciaLink));
      setTimeout(() => document.getElementById(`pendencia-${pendenciaLink}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
    }
    setParams(p => { p.delete('pendencia'); return p; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendenciaLink, loading]);

  const contadores = useMemo(() => ({
    total: pendencias.length,
    alta:  pendencias.filter(p => p.prioridade === 'alta').length,
    media: pendencias.filter(p => p.prioridade === 'media').length,
    baixa: pendencias.filter(p => p.prioridade === 'baixa').length,
  }), [pendencias]);

  const toggle = (id) => setExpandidas(prev => {
    const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n;
  });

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

      {/* Resumo */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <KpiPrio cor="gray"    label="Total"  valor={contadores.total} />
        <KpiPrio cor="rose"    label="Alta"   valor={contadores.alta}  />
        <KpiPrio cor="amber"   label="Média"  valor={contadores.media} />
        <KpiPrio cor="emerald" label="Baixa"  valor={contadores.baixa} />
      </div>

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
      ) : pendencias.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center">
          <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto mb-3" />
          <p className="text-sm font-semibold text-gray-700">Nenhuma pendência ativa</p>
          <p className="text-xs text-gray-500 mt-1">Tudo certo por aqui. A CCI te avisa por aqui quando houver algo novo.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {pendencias.map(p => {
            const cor = COR_PRIO[p.prioridade] || COR_PRIO.media;
            const expandida = expandidas.has(p.id);
            const respostas = respostasPorPend[p.id] || [];
            const aguardaVoce = svc.aguardandoCliente(p);
            return (
              <div key={p.id} id={`pendencia-${p.id}`} className={`bg-white rounded-2xl border ${cor.border} overflow-hidden`}>
                <button onClick={() => toggle(p.id)}
                  className="w-full p-4 text-left flex items-start gap-3 hover:bg-gray-50/50 transition-colors">
                  <span className={`h-2 w-2 rounded-full ${cor.chip} flex-shrink-0 mt-2`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-2 flex-wrap">
                      <h3 className="text-[13.5px] font-bold text-gray-900 flex-1 min-w-0">{p.titulo}</h3>
                      <span className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${cor.bg} ${cor.text} flex-shrink-0`}>
                        {PRIO_LABEL[p.prioridade]}
                      </span>
                    </div>
                    {p.descricao && (
                      <p className={`text-[12.5px] text-gray-600 mt-1 whitespace-pre-wrap ${expandida ? '' : 'line-clamp-2'}`}>
                        {p.descricao}
                      </p>
                    )}
                    {svc.anexosDaPendencia(p).length > 0 && !expandida && (
                      <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-blue-700">
                        <Paperclip className="h-3 w-3" /> {svc.anexosDaPendencia(p).length} anexo(s) — toque para ver
                      </span>
                    )}
                    <div className="flex items-center gap-2 text-[10.5px] text-gray-500 mt-2 flex-wrap">
                      <span className={`inline-flex items-center font-semibold px-1.5 py-0.5 rounded ${aguardaVoce ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                        {aguardaVoce ? 'Aguardando sua resposta' : 'Respondida · aguardando a CCI'}
                      </span>
                      <span className="text-gray-300">·</span>
                      <span className="inline-flex items-center gap-1" title="Criada em">
                        <Calendar className="h-3 w-3" />
                        criada {svc.fmtDataHora(p.criada_em)}
                      </span>
                      {p.mostrar_ate && (
                        <>
                          <span className="text-gray-300">·</span>
                          <span className="inline-flex items-center gap-1 text-amber-700">
                            ⏳ resolver até {svc.fmtDataHora(p.mostrar_ate)}
                          </span>
                        </>
                      )}
                      {respostas.length > 0 && (
                        <>
                          <span className="text-gray-300">·</span>
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare className="h-3 w-3" />
                            {respostas.length} mensagem(s)
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <span className="text-gray-400 flex-shrink-0 mt-1">
                    {expandida ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </span>
                </button>

                {expandida && (
                  <div className="border-t border-gray-100 bg-gray-50/30">
                    {svc.anexosDaPendencia(p).length > 0 && (
                      <div className="px-4 pt-3">
                        <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-gray-500">Anexos da CCI</p>
                        <ListaAnexos anexos={svc.anexosDaPendencia(p)} />
                      </div>
                    )}
                    {respostas.length > 0 && (
                      <div className="p-4 max-h-80 overflow-y-auto">
                        <ConversaPendencia respostas={respostas} lado="cliente" />
                      </div>
                    )}
                    <div className="p-3 border-t border-gray-100 flex gap-2">
                      <textarea
                        value={textosResposta[p.id] || ''}
                        onChange={e => setTextosResposta(prev => ({ ...prev, [p.id]: e.target.value }))}
                        placeholder="Sua resposta..."
                        rows={2}
                        onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) enviarResposta(p); }}
                        className="flex-1 rounded-lg border border-gray-200 px-3 py-2 text-[12.5px] focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 resize-none" />
                      <button onClick={() => enviarResposta(p)}
                        disabled={enviando === p.id || !(textosResposta[p.id] || '').trim()}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3 self-stretch text-xs font-semibold text-white">
                        {enviando === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Toast show={!!toast} type={toast?.type} message={toast?.message} onClose={() => setToast(null)} />
    </div>
  );
}

function KpiPrio({ cor, label, valor }) {
  const cores = {
    rose:    { bg: 'bg-rose-50',    text: 'text-rose-700'    },
    amber:   { bg: 'bg-amber-50',   text: 'text-amber-700'   },
    emerald: { bg: 'bg-emerald-50', text: 'text-emerald-700' },
    gray:    { bg: 'bg-gray-50',    text: 'text-gray-700'    },
  };
  const c = cores[cor] || cores.gray;
  return (
    <div className={`${c.bg} rounded-xl p-3.5`}>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">{label}</p>
      <p className={`text-2xl font-bold ${c.text} mt-0.5`}>{valor}</p>
    </div>
  );
}
