// Modal que aparece ao ABRIR o app (1x por sessão de aba) com as pendências
// que a CCI mandou para esse usuário e que ainda esperam a resposta dele.
// Mostra uma pendência por vez, com a conversa, e ele responde ali mesmo —
// não precisa ter a página Pendências liberada. "Responder depois" fecha; volta
// a aparecer na próxima vez que abrir o app, até ele responder (ou a CCI resolver).

import { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { X, AlertTriangle, ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, Loader2, Send } from 'lucide-react';
import { useClienteSession } from '../../../hooks/useAuth';
import * as svc from '../../../services/pendenciasService';
import ConversaPendencia from '../../pendencias/ConversaPendencia';

const FLAG_KEY = 'cci-pendencias-mostradas-v2';

const COR_PRIO = {
  alta:  { text: 'text-rose-700',    bg: 'bg-rose-50',    chip: 'bg-rose-500'    },
  media: { text: 'text-amber-700',   bg: 'bg-amber-50',   chip: 'bg-amber-500'   },
  baixa: { text: 'text-emerald-700', bg: 'bg-emerald-50', chip: 'bg-emerald-500' },
};
const PRIO_LABEL = { alta: 'Alta', media: 'Média', baixa: 'Baixa' };

export default function ModalPendenciasLogin() {
  const session = useClienteSession();
  const usuario = session?.usuario;
  const cliente = session?.cliente;
  const tipoCliente = session?.tipoCliente;
  const escopo = useMemo(() => svc.escopoDaSessao(session),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session?.usuario?.id, session?.chaveApi?.id, session?.asRede?.id, (session?.clientesRede || []).map(c => c.id).join(',')]);
  const chaveSessao = String(escopo.usuarioId || escopo.chaveApiId || escopo.asRedeId || '');

  const [pendencias, setPendencias] = useState(null); // null = carregando | array = pronto
  const [fechado, setFechado] = useState(false);
  const [indice, setIndice] = useState(0);
  const [respostas, setRespostas] = useState({});      // pendId → array | undefined (carregando)
  const [textos, setTextos] = useState({});            // pendId → rascunho
  const [respondidas, setRespondidas] = useState(() => new Set()); // respondidas neste modal
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(null);
  const fimRef = useRef(null);

  useEffect(() => {
    if (!chaveSessao) return undefined;
    // Se já foi mostrado nessa sessão pra esse usuário, não mostra de novo
    try {
      if (sessionStorage.getItem(FLAG_KEY) === chaveSessao) { setFechado(true); return undefined; }
    } catch { /* noop */ }
    let vivo = true;
    (async () => {
      try {
        const lista = await svc.pendenciasParaModal(escopo);
        if (!vivo) return;
        setPendencias(lista);
        // Registra visualização (pra recorrência): quando uma pendência
        // recorrente é EXIBIDA, marca data — assim só reaparece na próxima
        // ocorrência do padrão (diária/semanal/etc).
        if (cliente?.id) {
          lista.filter(svc.temRecorrencia).forEach(p => {
            svc.registrarVisualizacao({ pendenciaId: p.id, clienteId: escopo.clientesIds[0] || cliente.id })
              .catch(() => { /* noop */ });
          });
        }
      } catch {
        if (vivo) setPendencias([]);
      }
    })();
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveSessao]);

  const atual = pendencias?.[indice] || null;

  // Conversa da pendência que está na tela
  useEffect(() => {
    if (!atual?.id || respostas[atual.id]) return;
    let vivo = true;
    svc.listarRespostas(atual.id)
      .then(rs => { if (vivo) setRespostas(prev => ({ ...prev, [atual.id]: rs })); })
      .catch(() => { if (vivo) setRespostas(prev => ({ ...prev, [atual.id]: [] })); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atual?.id]);

  // rola a conversa até a última mensagem
  useEffect(() => { fimRef.current?.scrollIntoView({ block: 'nearest' }); }, [atual?.id, respostas]);

  const fechar = () => {
    try { sessionStorage.setItem(FLAG_KEY, chaveSessao); } catch { /* noop */ }
    setFechado(true);
  };

  // Não renderiza enquanto carrega, ou se já foi fechado, ou não há pendências
  if (fechado || !pendencias || pendencias.length === 0 || !atual) return null;

  const total = pendencias.length;
  const cor = COR_PRIO[atual.prioridade] || COR_PRIO.media;
  const conversa = respostas[atual.id];
  const texto = textos[atual.id] || '';
  const jaRespondi = respondidas.has(atual.id);
  const faltam = pendencias.filter(p => !respondidas.has(p.id)).length;
  const temPagina = (usuario?.permissoes || []).includes('pendencias');
  const linkLista = `/cliente/${tipoCliente === 'autosystem' ? 'autosystem' : 'webposto'}/pendencias?pendencia=${atual.id}`;

  const irPara = (i) => { setErro(null); setIndice(Math.max(0, Math.min(total - 1, i))); };

  const enviar = async () => {
    const msg = texto.trim();
    if (!msg || enviando) return;
    setEnviando(true); setErro(null);
    try {
      await svc.adicionarResposta({
        pendenciaId: atual.id,
        autorTipo: 'cliente',
        autorId: usuario?.id,
        autorNome: usuario?.nome,
        texto: msg,
      });
      const rs = await svc.listarRespostas(atual.id).catch(() => null);
      if (rs) setRespostas(prev => ({ ...prev, [atual.id]: rs }));
      setTextos(prev => ({ ...prev, [atual.id]: '' }));
      setRespondidas(prev => new Set(prev).add(atual.id));
    } catch (e) {
      setErro(e.message || 'Não foi possível enviar. Tente de novo.');
    } finally { setEnviando(false); }
  };

  // depois de responder: próxima que ainda falta, ou fecha
  const avancar = () => {
    const prox = pendencias.findIndex((p, i) => i !== indice && !respondidas.has(p.id));
    if (prox >= 0) irPara(prox); else fechar();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4"
      role="dialog" aria-modal="true" aria-label="Pendências da CCI">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-200 w-full sm:max-w-lg max-h-[92vh] sm:max-h-[88vh] overflow-hidden flex flex-col">
        {/* Cabeçalho */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100 bg-gradient-to-r from-amber-50/60 to-white flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-amber-100 flex items-center justify-center flex-shrink-0">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-[14px] font-bold text-gray-900">
              {total === 1 ? 'A CCI precisa de uma resposta sua' : `A CCI precisa de ${total} respostas suas`}
            </h2>
            <p className="text-[11.5px] text-gray-500">
              {total === 1 ? 'Responda aqui mesmo — leva um minuto.' : `Pendência ${indice + 1} de ${total}`}
            </p>
          </div>
          {total > 1 && (
            <div className="flex items-center gap-0.5 flex-shrink-0">
              <button onClick={() => irPara(indice - 1)} disabled={indice === 0} aria-label="Pendência anterior"
                className="h-8 w-8 flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-30">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button onClick={() => irPara(indice + 1)} disabled={indice === total - 1} aria-label="Próxima pendência"
                className="h-8 w-8 flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-30">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
          <button onClick={fechar} aria-label="Fechar"
            className="text-gray-400 hover:text-gray-700 h-8 w-8 flex items-center justify-center rounded-lg hover:bg-gray-100 flex-shrink-0">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Pendência + conversa */}
        <div className="flex-1 overflow-y-auto overscroll-contain">
          <div className="px-4 sm:px-5 pt-4 pb-3">
            <div className="flex items-start gap-2">
              <span className={`h-2 w-2 rounded-full ${cor.chip} flex-shrink-0 mt-1.5`} />
              <p className="text-[14.5px] font-bold text-gray-900 flex-1 min-w-0 break-words">{atual.titulo}</p>
              <span className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${cor.text} ${cor.bg} flex-shrink-0`}>
                {PRIO_LABEL[atual.prioridade]}
              </span>
            </div>
            {atual.descricao && (
              <p className="text-[13px] text-gray-700 mt-2 whitespace-pre-wrap break-words leading-relaxed">{atual.descricao}</p>
            )}
            <p className="text-[10.5px] text-gray-400 mt-2">
              Enviada em {svc.fmtDataHora(atual.criada_em)}
              {atual.mostrar_ate && <span className="text-amber-700"> · responder até {svc.fmtDataHora(atual.mostrar_ate)}</span>}
            </p>
          </div>

          {conversa === undefined ? (
            <div className="py-4 flex items-center justify-center text-gray-400 gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span className="text-xs">Carregando conversa...</span>
            </div>
          ) : conversa.length > 0 && (
            <div className="px-4 sm:px-5 py-3 border-t border-gray-100 bg-gray-50/50">
              <ConversaPendencia respostas={conversa} lado="cliente" />
            </div>
          )}
          <div ref={fimRef} />
        </div>

        {/* Responder */}
        {jaRespondi ? (
          <div className="px-4 sm:px-5 py-3 border-t border-gray-100 bg-emerald-50/60 flex items-center gap-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 flex-shrink-0" />
            <p className="text-[12.5px] font-medium text-emerald-800 flex-1">Resposta enviada. A CCI foi avisada.</p>
            <button onClick={avancar}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-[12.5px] font-semibold text-white shadow-sm transition-colors">
              {faltam > 0 ? 'Próxima' : 'Concluir'}
              {faltam > 0 && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        ) : (
          <div className="px-4 sm:px-5 py-3 border-t border-gray-100 bg-gray-50/40 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3">
            <textarea
              value={texto}
              onChange={e => setTextos(prev => ({ ...prev, [atual.id]: e.target.value }))}
              onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) enviar(); }}
              placeholder="Escreva sua resposta para a CCI..."
              rows={3}
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 resize-none" />
            {erro && <p className="mt-1 text-[11.5px] text-red-600">{erro}</p>}
            <div className="mt-2 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button onClick={fechar} className="text-[12px] font-medium text-gray-500 hover:text-gray-800">
                  Responder depois
                </button>
                {temPagina && (
                  <Link to={linkLista} onClick={fechar} className="hidden sm:inline text-[12px] font-medium text-blue-600 hover:text-blue-800 truncate">
                    Abrir em Pendências
                  </Link>
                )}
              </div>
              <button onClick={enviar} disabled={enviando || !texto.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-[12.5px] font-semibold text-white shadow-sm transition-colors">
                {enviando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Enviar resposta
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
