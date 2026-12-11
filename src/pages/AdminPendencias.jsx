// Admin · BPO · Pendências
//
// CRUD de pendências CCI → clientes. Cada pendência vai para uma rede inteira
// (Webposto ou Autosystem) ou para uma empresa, e pode ser direcionada a
// PESSOAS específicas (ex.: só o proprietário). O cliente é avisado no sino/push,
// vê um aviso ao abrir o app que leva à página Pendências, e responde por lá; a
// resposta volta como notificação aqui.
// Tem prioridade (alta/média/baixa) e, opcionalmente, janela de exibição e
// repetição. Fica visível na lista até o admin marcar como resolvida.
// `?pendencia=<id>` (link da notificação) já abre a conversa.

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Loader2, AlertCircle, Plus, X, CheckCircle2, RefreshCw, Trash2,
  MessageSquare, Calendar, Network, Building2, Edit2, Users, ChevronDown, UserCog,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Toast from '../components/ui/Toast';
import FiltrosFlutuantes from '../components/ui/FiltrosFlutuantes';
import ConversaPendencia from '../components/pendencias/ConversaPendencia';
import { CampoAnexos, ListaAnexos } from '../components/pendencias/AnexosPendencia';
import { useAdminSession } from '../hooks/useAuth';
import { useAtualizacaoAutomatica } from '../hooks/useAtualizacaoAutomatica';
import * as svc from '../services/pendenciasService';

const COR_PRIORIDADE = {
  alta:  { bg: 'bg-rose-50',    border: 'border-rose-200',    text: 'text-rose-700',    badge: 'bg-rose-500'    },
  media: { bg: 'bg-amber-50',   border: 'border-amber-200',   text: 'text-amber-700',   badge: 'bg-amber-500'   },
  baixa: { bg: 'bg-emerald-50', border: 'border-emerald-200', text: 'text-emerald-700', badge: 'bg-emerald-500' },
};

// Rede da pendência como chave única dos dois ERPs: "wp:<id>" | "as:<id>"
const chaveRede = (tipo, id) => (id ? `${tipo === 'autosystem' ? 'as' : 'wp'}:${id}` : '');
function redeDaPendencia(p) {
  const wp = p.chave_api_id || p.cliente?.chave_api_id;
  const as = p.as_rede_id || p.cliente?.as_rede_id;
  return wp ? `wp:${wp}` : as ? `as:${as}` : '';
}
const clienteRespondeu = (p) => p.status === 'aberta' && p.ultima_resposta_tipo === 'cliente';

export default function AdminPendencias() {
  const session = useAdminSession();
  const usuarioId = session?.usuario?.id;
  const usuarioNome = session?.usuario?.nome;
  const [params, setParams] = useSearchParams();
  const pendenciaLink = params.get('pendencia');

  const [pendencias, setPendencias] = useState([]);
  const [destinos, setDestinos] = useState({ redes: [], clientes: [] });
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState(null);
  const [toast, setToast] = useState(null);

  // Filtros
  const [filtroStatus, setFiltroStatus] = useState('aberta');
  const [filtroPrioridade, setFiltroPrioridade] = useState('todas');
  const [filtroRede, setFiltroRede] = useState('');
  const [busca, setBusca] = useState('');

  // Modal de criar/editar
  const [editando, setEditando] = useState(null); // null | 'novo' | objeto pendencia

  // Painel de respostas
  const [respostasAbertas, setRespostasAbertas] = useState(null); // pendencia
  const [respostas, setRespostas] = useState([]);
  const [respostaTexto, setRespostaTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const conversaIdRef = useRef(null);
  useEffect(() => { conversaIdRef.current = respostasAbertas?.id || null; }, [respostasAbertas]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // silencioso = recarga do tempo real (sem trocar a lista pelo "Carregando")
  const carregar = useCallback(async ({ silencioso = false } = {}) => {
    if (!silencioso) { setLoading(true); setErro(null); }
    try {
      const [pends, dest] = await Promise.all([svc.listarPendencias({}), svc.listarDestinos()]);
      setPendencias(pends);
      setDestinos(dest);
      // conversa aberta: traz as mensagens novas
      const idConversa = conversaIdRef.current;
      if (idConversa) {
        const rs = await svc.listarRespostas(idConversa);
        if (conversaIdRef.current === idConversa) setRespostas(rs);
      }
    } catch (err) { if (!silencioso) setErro(err.message); }
    finally { if (!silencioso) setLoading(false); }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  // Tempo real: resposta do cliente aparece sem recarregar
  const recarregarSilencioso = useCallback(() => carregar({ silencioso: true }), [carregar]);
  useAtualizacaoAutomatica({
    canal: 'pendencias-admin',
    tabelas: [{ table: 'cci_pendencias' }, { table: 'cci_pendencia_resposta' }, { table: 'cci_pendencia_anexo' }],
    recarregar: recarregarSilencioso,
  });

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return pendencias
      .filter(p => filtroStatus === 'todas'
        || (filtroStatus === 'respondeu' ? clienteRespondeu(p) : p.status === filtroStatus))
      .filter(p => filtroPrioridade === 'todas' || p.prioridade === filtroPrioridade)
      .filter(p => !filtroRede || redeDaPendencia(p) === filtroRede)
      .filter(p => !q || (p.titulo || '').toLowerCase().includes(q) || (p.descricao || '').toLowerCase().includes(q));
  }, [pendencias, filtroStatus, filtroPrioridade, filtroRede, busca]);

  const contadores = useMemo(() => ({
    todas:     pendencias.length,
    abertas:   pendencias.filter(p => p.status === 'aberta').length,
    respondeu: pendencias.filter(clienteRespondeu).length,
    resolvidas:pendencias.filter(p => p.status === 'resolvida').length,
  }), [pendencias]);

  const avisar = (type, message) => setToast({ type, message });

  const resolver = async (p) => {
    if (!confirm(`Marcar "${p.titulo}" como resolvida?`)) return;
    try {
      await svc.resolverPendencia(p.id, usuarioId);
      avisar('success', 'Pendência resolvida');
      if (respostasAbertas?.id === p.id) fecharRespostas();
      await carregar({ silencioso: true });
    } catch (err) { avisar('error', err.message); }
  };

  const reabrir = async (p) => {
    try {
      await svc.reabrirPendencia(p.id);
      avisar('success', 'Pendência reaberta');
      await carregar({ silencioso: true });
    } catch (err) { avisar('error', err.message); }
  };

  const excluir = async (p) => {
    if (!confirm(`Excluir permanentemente "${p.titulo}"? Não há como desfazer.`)) return;
    try {
      await svc.excluirPendencia(p.id);
      avisar('success', 'Pendência excluída');
      await carregar({ silencioso: true });
    } catch (err) { avisar('error', err.message); }
  };

  const abrirRespostas = useCallback(async (p) => {
    setRespostasAbertas(p);
    setRespostas([]);
    try {
      const rs = await svc.listarRespostas(p.id);
      setRespostas(rs);
    } catch (err) { setToast({ type: 'error', message: err.message }); }
  }, []);

  const fecharRespostas = () => { setRespostasAbertas(null); setRespostas([]); setRespostaTexto(''); };

  // Veio do link da notificação ("cliente respondeu"): abre a conversa
  useEffect(() => {
    if (!pendenciaLink || loading) return;
    const alvo = pendencias.find(p => p.id === pendenciaLink);
    if (alvo) {
      if (alvo.status !== 'aberta') setFiltroStatus('todas');
      abrirRespostas(alvo);
    }
    setParams(p => { p.delete('pendencia'); return p; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendenciaLink, loading]);

  const enviarResposta = async () => {
    if (!respostaTexto.trim()) return;
    setEnviando(true);
    try {
      await svc.adicionarResposta({
        pendenciaId: respostasAbertas.id,
        autorTipo: 'admin',
        autorId: usuarioId,
        autorNome: usuarioNome,
        texto: respostaTexto.trim(),
      });
      const rs = await svc.listarRespostas(respostasAbertas.id);
      setRespostas(rs);
      setRespostaTexto('');
      carregar({ silencioso: true });
    } catch (err) { avisar('error', err.message); }
    finally { setEnviando(false); }
  };

  // a conversa aberta acompanha a lista (status / quem respondeu por último)
  const pendenciaConversa = respostasAbertas
    ? (pendencias.find(p => p.id === respostasAbertas.id) || respostasAbertas)
    : null;

  return (
    <div>
      <PageHeader title="Pendências" description="Dúvidas e assuntos que dependem da resposta do cliente">
        <button onClick={() => carregar()} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
        <button onClick={() => setEditando('novo')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-2 text-xs font-semibold text-white shadow-sm transition-colors">
          <Plus className="h-3.5 w-3.5" />
          Nova pendência
        </button>
      </PageHeader>

      {/* Resumo */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <CardKpi cor="rose"    label="Abertas"           valor={contadores.abertas}   />
        <CardKpi cor="blue"    label="Cliente respondeu" valor={contadores.respondeu} />
        <CardKpi cor="emerald" label="Resolvidas"        valor={contadores.resolvidas} />
        <CardKpi cor="gray"    label="Total"             valor={contadores.todas}     />
      </div>

      {/* Filtros */}
      <FiltrosFlutuantes className="mb-4" ativos={(filtroStatus !== 'todas' ? 1 : 0) + (filtroRede ? 1 : 0) + (filtroPrioridade !== 'todas' ? 1 : 0) + (busca.trim() ? 1 : 0)}>
      <div className="bg-white rounded-xl border border-gray-200 p-3 flex flex-wrap items-center gap-2">
        <Tabs value={filtroStatus} onChange={setFiltroStatus} options={[
          { value: 'aberta',    label: 'Abertas',           badge: contadores.abertas },
          { value: 'respondeu', label: 'Cliente respondeu', badge: contadores.respondeu },
          { value: 'resolvida', label: 'Resolvidas',        badge: contadores.resolvidas },
          { value: 'todas',     label: 'Todas',             badge: contadores.todas },
        ]} />
        <span className="text-gray-300">·</span>
        <select value={filtroRede} onChange={e => setFiltroRede(e.target.value)} aria-label="Filtrar por rede"
          className="h-8 max-w-[14rem] rounded-md border border-gray-200 bg-white px-2 text-[12px]">
          <option value="">Todas as redes</option>
          {destinos.redes.map(r => <option key={chaveRede(r.tipo, r.id)} value={chaveRede(r.tipo, r.id)}>{r.nome}</option>)}
        </select>
        <select value={filtroPrioridade} onChange={e => setFiltroPrioridade(e.target.value)} aria-label="Filtrar por prioridade"
          className="h-8 rounded-md border border-gray-200 bg-white px-2 text-[12px]">
          <option value="todas">Todas prioridades</option>
          <option value="alta">Alta</option>
          <option value="media">Média</option>
          <option value="baixa">Baixa</option>
        </select>
        <input type="text" value={busca} onChange={e => setBusca(e.target.value)}
          placeholder="Buscar por título ou descrição..."
          className="ml-auto h-8 w-full sm:w-72 rounded-md border border-gray-200 bg-white px-3 text-[12px] focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
      </div>
      </FiltrosFlutuantes>

      {/* Lista */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-gray-500 gap-2">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          <span className="text-sm">Carregando pendências...</span>
        </div>
      ) : erro ? (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
          <p className="text-sm text-red-800">{erro}</p>
        </div>
      ) : filtradas.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-xl p-12 text-center text-sm text-gray-500">
          Nenhuma pendência encontrada{filtroStatus !== 'todas' || filtroRede || busca ? ' com esses filtros' : ''}.
        </div>
      ) : (
        <div className="space-y-2">
          {filtradas.map(p => (
            <ItemPendencia key={p.id} pendencia={p}
              onResolver={() => resolver(p)}
              onReabrir={() => reabrir(p)}
              onExcluir={() => excluir(p)}
              onEditar={() => setEditando(p)}
              onAbrirRespostas={() => abrirRespostas(p)} />
          ))}
        </div>
      )}

      {/* Modal criar/editar */}
      {editando && (
        <ModalPendencia
          pendencia={editando === 'novo' ? null : editando}
          destinos={destinos}
          pendencias={pendencias}
          onSalvar={async ({ arquivos = [], ...payload }) => {
            const nova = editando === 'novo';
            const p = nova
              ? await svc.criarPendencia({ ...payload, criadaPor: usuarioId })
              : await svc.atualizarPendencia(editando.id, payload);
            // Anexos depois de gravar (o caminho no bucket usa o id). Falha num
            // arquivo não desfaz a pendência: avisa quais ficaram de fora.
            const falhas = [];
            for (const f of arquivos) {
              try { await svc.anexarArquivo(p.id, f); } catch (err) { falhas.push(err.message); }
            }
            setEditando(null);
            await carregar({ silencioso: true });
            if (falhas.length) avisar('error', `Pendência ${nova ? 'enviada' : 'salva'}, mas ${falhas.length} anexo(s) não subiram: ${falhas.join(' · ')}`);
            else avisar('success', nova ? 'Pendência enviada. O cliente foi avisado.' : 'Pendência atualizada');
          }}
          onRemoverAnexo={async (a) => {
            await svc.removerAnexo(a);
            await carregar({ silencioso: true });
          }}
          onFechar={() => setEditando(null)} />
      )}

      {/* Modal respostas */}
      {pendenciaConversa && (
        <ModalRespostas
          pendencia={pendenciaConversa}
          respostas={respostas}
          texto={respostaTexto}
          setTexto={setRespostaTexto}
          enviando={enviando}
          onEnviar={enviarResposta}
          onResolver={() => resolver(pendenciaConversa)}
          onFechar={fecharRespostas} />
      )}

      <Toast show={!!toast} type={toast?.type} message={toast?.message} onClose={() => setToast(null)} />
    </div>
  );
}

// ─── Subcomponentes ──────────────────────────────────────────

function CardKpi({ cor, label, valor }) {
  const cores = {
    rose:    { bg: 'bg-rose-50',    text: 'text-rose-700'    },
    blue:    { bg: 'bg-blue-50',    text: 'text-blue-700'    },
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

function Tabs({ value, onChange, options }) {
  return (
    <div className="inline-flex items-center gap-0.5 rounded-md bg-gray-100 p-0.5 flex-wrap">
      {options.map(o => (
        <button key={o.value} onClick={() => onChange(o.value)}
          className={`px-3 h-7 rounded text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-colors ${
            value === o.value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'
          }`}>
          {o.label}
          {o.badge != null && (
            <span className={`text-[9.5px] font-bold px-1 rounded ${value === o.value ? 'bg-blue-100 text-blue-700' : 'bg-gray-200 text-gray-600'}`}>
              {o.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

function escopoDe(p) {
  if (p.cliente_id) return { icone: Building2, label: p.cliente?.nome || '—', sublabel: 'empresa' };
  return { icone: Network, label: (p.chave_api || p.as_rede)?.nome || '—', sublabel: 'rede inteira' };
}

// "Para: Fulano, Beltrano" | "todos com acesso a Pendências"
function resumoDestinatarios(p) {
  const us = p.destinatarios_usuarios || [];
  if (us.length === 0) return 'todos com acesso a Pendências';
  const nomes = us.slice(0, 3).map(u => u.nome).join(', ');
  return us.length > 3 ? `${nomes} +${us.length - 3}` : nomes;
}

function ChipSituacao({ pendencia: p }) {
  if (p.status !== 'aberta') return null;
  return clienteRespondeu(p) ? (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-600 text-white flex-shrink-0">
      <MessageSquare className="h-3 w-3" /> Cliente respondeu
    </span>
  ) : (
    <span className="inline-flex items-center text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-gray-100 text-gray-500 flex-shrink-0">
      Aguardando cliente
    </span>
  );
}

function ItemPendencia({ pendencia: p, onResolver, onReabrir, onExcluir, onEditar, onAbrirRespostas }) {
  const cor = COR_PRIORIDADE[p.prioridade] || COR_PRIORIDADE.media;
  const escopo = escopoDe(p);
  const Escopo = escopo.icone;
  const resolvida = p.status === 'resolvida';

  return (
    <div className={`bg-white rounded-xl border ${cor.border} overflow-hidden ${resolvida ? 'opacity-60' : ''}`}>
      <div className="p-3.5 flex items-start gap-3 flex-wrap sm:flex-nowrap">
        <div className={`h-1.5 w-1.5 rounded-full ${cor.badge} mt-2 flex-shrink-0`} title={p.prioridade} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2 flex-wrap">
            <div className="min-w-0 flex-1">
              <h3 className="text-[13.5px] font-bold text-gray-900 truncate">{p.titulo}</h3>
              {p.descricao && (
                <p className="text-[12px] text-gray-600 mt-0.5 whitespace-pre-wrap line-clamp-2">{p.descricao}</p>
              )}
              <ListaAnexos anexos={svc.anexosDaPendencia(p)} className="mt-2" />
            </div>
            <ChipSituacao pendencia={p} />
            <span className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${cor.bg} ${cor.text} flex-shrink-0`}>
              {p.prioridade}
            </span>
          </div>

          <div className="flex items-center gap-2 text-[10.5px] text-gray-500 mt-2 flex-wrap">
            <span className="inline-flex items-center gap-1">
              <Escopo className="h-3 w-3" />
              <span className="font-medium">{escopo.label}</span>
              <span className="text-gray-400">· {escopo.sublabel}</span>
            </span>
            <span className="text-gray-300">·</span>
            <span className="inline-flex items-center gap-1" title="Quem vê esta pendência no portal do cliente">
              <Users className="h-3 w-3" />
              para <span className="font-medium">{resumoDestinatarios(p)}</span>
            </span>
            {p.mostrar_apos && (
              <>
                <span className="text-gray-300">·</span>
                <span className="inline-flex items-center gap-1" title="Aparece a partir de">
                  <Calendar className="h-3 w-3" />
                  desde {svc.fmtDataHora(p.mostrar_apos)}
                </span>
              </>
            )}
            {p.mostrar_ate && (
              <>
                <span className="text-gray-300">·</span>
                <span className="inline-flex items-center gap-1" title="Aparece até">
                  <Calendar className="h-3 w-3" />
                  até {svc.fmtDataHora(p.mostrar_ate)}
                </span>
              </>
            )}
            {(() => {
              const r = svc.resumirRecorrencia(p.recorrencia);
              if (!r) return null;
              return (
                <>
                  <span className="text-gray-300">·</span>
                  <span className="inline-flex items-center gap-1 text-blue-700 font-medium" title="Frequência de exibição">
                    🔁 {r}
                  </span>
                </>
              );
            })()}
            <span className="text-gray-300">·</span>
            <span title="Criada em">
              criada {svc.fmtDataHora(p.criada_em)}{p.criada_por_usuario?.nome ? ` por ${p.criada_por_usuario.nome}` : ''}
            </span>
            {p.ultima_resposta_em && !resolvida && (
              <>
                <span className="text-gray-300">·</span>
                <span>última mensagem {svc.fmtDataHora(p.ultima_resposta_em)}</span>
              </>
            )}
            {resolvida && (
              <>
                <span className="text-gray-300">·</span>
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" />
                  resolvida {svc.fmtDataHora(p.resolvida_em)}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          <button onClick={onAbrirRespostas}
            title="Ver/responder mensagens"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
              clienteRespondeu(p) ? 'border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
            }`}>
            <MessageSquare className="h-3 w-3" />
            Conversa
          </button>
          {!resolvida ? (
            <>
              <button onClick={onEditar}
                title="Editar"
                className="rounded-md border border-gray-200 bg-white hover:bg-gray-50 px-2 py-1 text-[11px] font-medium text-gray-700">
                <Edit2 className="h-3 w-3" />
              </button>
              <button onClick={onResolver}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white">
                <CheckCircle2 className="h-3 w-3" />
                Resolver
              </button>
            </>
          ) : (
            <button onClick={onReabrir}
              className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white hover:bg-gray-50 px-2 py-1 text-[11px] font-medium text-gray-700">
              <RefreshCw className="h-3 w-3" />
              Reabrir
            </button>
          )}
          <button onClick={onExcluir}
            title="Excluir"
            className="rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[11px] font-medium text-rose-700">
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

function toLocalInput(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const CLS_INPUT = 'w-full h-10 rounded-lg border border-gray-200 px-3 text-sm bg-white focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-gray-50 disabled:text-gray-500';

function ModalPendencia({ pendencia, destinos, pendencias, onSalvar, onRemoverAnexo, onFechar }) {
  const editar = !!pendencia;
  const [titulo, setTitulo] = useState(pendencia?.titulo || '');
  const [descricao, setDescricao] = useState(pendencia?.descricao || '');
  const [prioridade, setPrioridade] = useState(pendencia?.prioridade || 'media');
  // Destino: rede (obrigatória) + empresa (opcional). Na edição fica travado.
  const [redeKey, setRedeKey] = useState(() => {
    if (!pendencia) return '';
    const emp = pendencia.cliente_id ? destinos.clientes.find(c => c.id === pendencia.cliente_id) : null;
    return redeDaPendencia({ ...pendencia, cliente: emp || pendencia.cliente });
  });
  const [clienteId, setClienteId] = useState(pendencia?.cliente_id || '');
  // Quem vê: todos com acesso a Pendências OU pessoas escolhidas
  const [modoDest, setModoDest] = useState(pendencia && !pendencia.destinatarios?.length ? 'todos' : 'pessoas');
  const [selecionados, setSelecionados] = useState(() => new Set(pendencia?.destinatarios || []));
  const [pessoas, setPessoas] = useState(null); // null = carregando | array
  const [erroPessoas, setErroPessoas] = useState(null);
  const mexeuNaSelecao = useRef(editar);

  const [mostrarApos, setMostrarApos] = useState(
    pendencia?.mostrar_apos ? toLocalInput(pendencia.mostrar_apos) : ''
  );
  const [mostrarAte, setMostrarAte] = useState(
    pendencia?.mostrar_ate ? toLocalInput(pendencia.mostrar_ate) : ''
  );
  // Recorrência
  const [recTipo, setRecTipo] = useState(pendencia?.recorrencia?.tipo || 'nenhuma');
  const [recDias, setRecDias] = useState(
    Array.isArray(pendencia?.recorrencia?.dias) ? pendencia.recorrencia.dias : []
  );
  const [recIntervalo, setRecIntervalo] = useState(
    pendencia?.recorrencia?.tipo === 'intervalo' ? (pendencia.recorrencia.dias || 7) : 7
  );
  const [avancado, setAvancado] = useState(
    !!(pendencia?.mostrar_apos || pendencia?.mostrar_ate || svc.temRecorrencia(pendencia))
  );
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState(null);
  const [arquivos, setArquivos] = useState([]); // File[] a enviar
  // os já enviados (edição) vêm da lista; removidos somem daqui na hora
  const [anexosSalvos, setAnexosSalvos] = useState(() => svc.anexosDaPendencia(pendencia));

  const [redeTipo, redeId] = redeKey ? redeKey.split(':') : ['', ''];
  const empresasDaRede = useMemo(() => destinos.clientes.filter(c =>
    redeTipo === 'wp' ? c.chave_api_id === redeId : redeTipo === 'as' ? c.as_rede_id === redeId : false,
  ), [destinos.clientes, redeTipo, redeId]);

  // Pessoas da rede (e da empresa, se escolhida)
  useEffect(() => {
    if (!redeId) { setPessoas([]); return undefined; }
    let vivo = true;
    setPessoas(null); setErroPessoas(null);
    svc.listarPessoasDaRede({
      chaveApiId: redeTipo === 'wp' ? redeId : null,
      asRedeId:   redeTipo === 'as' ? redeId : null,
      clienteId:  clienteId || null,
    }).then(lista => {
      if (!vivo) return;
      setPessoas(lista);
      const ids = new Set(lista.map(u => u.id));
      setSelecionados(prev => {
        if (mexeuNaSelecao.current) return new Set([...prev].filter(id => ids.has(id))); // quem saiu da lista sai da seleção
        // pendência nova: sugere as mesmas pessoas da última pendência enviada a
        // essa rede; rede com uma pessoa só já vem com ela. Senão, ninguém —
        // não dá para adivinhar quem é o proprietário (não há esse campo).
        const ultima = (pendencias || []).find(p => p.destinatarios?.length && redeDaPendencia(p) === `${redeTipo}:${redeId}`);
        const sugestao = (ultima?.destinatarios || []).filter(id => ids.has(id));
        if (sugestao.length) return new Set(sugestao);
        return new Set(lista.length === 1 ? [lista[0].id] : []);
      });
    }).catch(e => { if (vivo) { setPessoas([]); setErroPessoas(e.message); } });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redeTipo, redeId, clienteId]);

  const togglePessoa = (id) => {
    mexeuNaSelecao.current = true;
    setSelecionados(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };

  // Monta objeto recorrencia a partir do form
  const montarRecorrencia = () => {
    if (recTipo === 'nenhuma') return null;
    if (recTipo === 'diaria')  return { tipo: 'diaria' };
    if (recTipo === 'dias_semana') return { tipo: 'dias_semana', dias: recDias };
    if (recTipo === 'intervalo')   return { tipo: 'intervalo', dias: Math.max(1, Number(recIntervalo) || 1) };
    return null;
  };

  const toggleDiaSemana = (v) => setRecDias(prev =>
    prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v].sort()
  );

  const submit = async (e) => {
    e?.preventDefault();
    setErro(null);
    if (!redeId) { setErro('Selecione a rede.'); return; }
    if (modoDest === 'pessoas' && selecionados.size === 0) {
      setErro('Marque pelo menos uma pessoa, ou escolha "Todos com acesso a Pendências".');
      return;
    }
    if (recTipo === 'dias_semana' && recDias.length === 0) {
      setAvancado(true);
      setErro('Selecione pelo menos 1 dia da semana.');
      return;
    }
    setSalvando(true);
    try {
      await onSalvar({
        titulo: titulo.trim(),
        descricao: descricao.trim() || null,
        prioridade,
        chaveApiId: redeTipo === 'wp' ? redeId : null,
        asRedeId:   redeTipo === 'as' ? redeId : null,
        clienteId:  clienteId || null,
        destinatarios: modoDest === 'pessoas' ? [...selecionados] : null,
        mostrarApos: mostrarApos ? new Date(mostrarApos).toISOString() : null,
        mostrarAte:  mostrarAte  ? new Date(mostrarAte).toISOString()  : null,
        recorrencia: montarRecorrencia(),
        arquivos,
      });
    } catch (err) {
      setErro(err.message || 'Não foi possível salvar.');
    } finally { setSalvando(false); }
  };

  const redesWp = destinos.redes.filter(r => r.tipo === 'webposto');
  const redesAs = destinos.redes.filter(r => r.tipo === 'autosystem');
  const semPagina = (pessoas || []).filter(u => selecionados.has(u.id) && !u.temPagina).length;

  return (
    // Sem fechar ao clicar fora: um clique sem querer perdia o que já foi
    // digitado. Fecha só pelo X ou por Cancelar.
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <form onSubmit={submit}
        onPaste={e => { const fs = svc.arquivosColados(e); if (fs.length) { e.preventDefault(); setArquivos(a => [...a, ...fs]); } }}
        className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-xl max-h-[90vh] overflow-hidden flex flex-col">
        <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between gap-3">
          <h2 className="text-[14px] font-bold text-gray-900">
            {editar ? 'Editar pendência' : 'Nova pendência'}
          </h2>
          <button type="button" onClick={onFechar} className="text-gray-400 hover:text-gray-700 p-1 rounded hover:bg-gray-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 overflow-y-auto">
          <Campo label="Título *">
            <input type="text" required value={titulo} onChange={e => setTitulo(e.target.value)} autoFocus={!editar}
              placeholder="Ex: PIX de R$ 1.500,00 em 28/11 no Sicoob — o que é?"
              className={CLS_INPUT} />
          </Campo>

          <Campo label="Descrição">
            <textarea value={descricao} onChange={e => setDescricao(e.target.value)}
              placeholder="Explique o que você precisa saber ou o que o cliente precisa fazer..."
              rows={4}
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
          </Campo>

          <Campo label="Anexos" hint="print, imagem ou arquivo">
            <CampoAnexos arquivos={arquivos} onChange={setArquivos}
              existentes={anexosSalvos}
              onRemoverExistente={async (a) => {
                try {
                  await onRemoverAnexo(a);
                  setAnexosSalvos(l => l.filter(x => x.id !== a.id));
                } catch (err) { setErro('Não foi possível remover o anexo: ' + err.message); }
              }} />
          </Campo>

          <Campo label="Prioridade *">
            <div className="inline-flex rounded-lg overflow-hidden border border-gray-200">
              {svc.PRIORIDADES.map(p => (
                <button key={p.key} type="button" onClick={() => setPrioridade(p.key)}
                  className={`px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                    prioridade === p.key
                      ? `${COR_PRIORIDADE[p.key].bg} ${COR_PRIORIDADE[p.key].text}`
                      : 'bg-white text-gray-500 hover:bg-gray-50'
                  }`}>
                  {p.label}
                </button>
              ))}
            </div>
          </Campo>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Campo label="Rede *" hint={editar ? 'não muda depois de criada' : null}>
              <select required value={redeKey} disabled={editar}
                onChange={e => { setRedeKey(e.target.value); setClienteId(''); }}
                className={CLS_INPUT}>
                <option value="">Selecione a rede...</option>
                {redesWp.length > 0 && (
                  <optgroup label="Webposto">
                    {redesWp.map(r => <option key={r.id} value={chaveRede(r.tipo, r.id)}>{r.nome}</option>)}
                  </optgroup>
                )}
                {redesAs.length > 0 && (
                  <optgroup label="Autosystem">
                    {redesAs.map(r => <option key={r.id} value={chaveRede(r.tipo, r.id)}>{r.nome}</option>)}
                  </optgroup>
                )}
              </select>
            </Campo>
            <Campo label="Empresa">
              <select value={clienteId} disabled={editar || !redeId}
                onChange={e => setClienteId(e.target.value)}
                className={CLS_INPUT}>
                <option value="">Toda a rede</option>
                {empresasDaRede.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </Campo>
          </div>

          <Campo label="Quem vai ver e responder *">
            <div className="inline-flex rounded-lg overflow-hidden border border-gray-200 mb-2">
              <button type="button" onClick={() => setModoDest('pessoas')}
                className={`px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1 ${modoDest === 'pessoas' ? 'bg-blue-50 text-blue-700' : 'bg-white text-gray-500 hover:bg-gray-50'}`}>
                <Users className="h-3 w-3" /> Pessoas específicas
              </button>
              <button type="button" onClick={() => setModoDest('todos')}
                className={`px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1 ${modoDest === 'todos' ? 'bg-blue-50 text-blue-700' : 'bg-white text-gray-500 hover:bg-gray-50'}`}>
                <Network className="h-3 w-3" /> Todos com acesso a Pendências
              </button>
            </div>

            {modoDest === 'todos' ? (
              <p className="text-[11.5px] text-gray-500">
                Todos os usuários {clienteId ? 'dessa empresa' : 'da rede'} que têm a página Pendências liberada são avisados e podem responder.
              </p>
            ) : !redeId ? (
              <p className="text-[11.5px] text-gray-500">Escolha a rede para ver as pessoas.</p>
            ) : pessoas === null ? (
              <p className="text-[11.5px] text-gray-500 inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando pessoas...
              </p>
            ) : erroPessoas ? (
              <p className="text-[11.5px] text-red-600">{erroPessoas}</p>
            ) : pessoas.length === 0 ? (
              <p className="text-[11.5px] text-amber-700">
                Nenhum usuário ativo {clienteId ? 'com acesso a essa empresa' : 'nessa rede'}. Cadastre em Cadastros › Usuários.
              </p>
            ) : (
              <>
                <div className="rounded-lg border border-gray-200 divide-y divide-gray-100 max-h-48 overflow-y-auto">
                  {pessoas.map(u => (
                    <label key={u.id} className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-gray-50">
                      <input type="checkbox" checked={selecionados.has(u.id)} onChange={() => togglePessoa(u.id)}
                        className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] font-medium text-gray-900 truncate">{u.nome}</span>
                        <span className="block text-[10.5px] text-gray-500 truncate">{u.email}</span>
                      </span>
                      {u.gestor && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 flex-shrink-0" title="Pode gerenciar os usuários da rede">
                          <UserCog className="h-3 w-3" /> Gestor da rede
                        </span>
                      )}
                      {!u.temPagina && (
                        <span className="text-[10px] text-gray-400 flex-shrink-0" title="Sem Pendências no menu: abre a página pelo aviso ou pela notificação e vê só o que foi enviado para ela">
                          sem menu
                        </span>
                      )}
                    </label>
                  ))}
                </div>
                <p className="text-[11px] text-gray-500 mt-1.5">
                  Só as pessoas marcadas veem a pendência: recebem a notificação e o aviso ao abrir o app.
                  {semPagina > 0 && ' Quem está "sem menu" não tem Pendências no menu: abre a página pelo aviso ou pela notificação e vê só o que foi enviado para ela.'}
                </p>
              </>
            )}
          </Campo>

          {/* Agendar / repetir: opcional, recolhido */}
          <div className="rounded-xl border border-gray-200">
            <button type="button" onClick={() => setAvancado(v => !v)} aria-expanded={avancado}
              className="w-full px-3 py-2 flex items-center gap-2 text-left">
              <Calendar className="h-3.5 w-3.5 text-gray-500" />
              <span className="text-[12px] font-semibold text-gray-700 flex-1">Agendar ou repetir o aviso</span>
              <span className="text-[10.5px] text-gray-400">opcional</span>
              <ChevronDown className={`h-4 w-4 text-gray-400 transition-transform ${avancado ? 'rotate-180' : ''}`} />
            </button>
            {avancado && (
              <div className="px-3 pb-3 space-y-3 border-t border-gray-100 pt-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Campo label="Aparecer a partir de" hint="vazio = imediato">
                    <input type="datetime-local" value={mostrarApos} onChange={e => setMostrarApos(e.target.value)}
                      className={CLS_INPUT} />
                  </Campo>
                  <Campo label="Aparecer até" hint="vazio = sem prazo">
                    <input type="datetime-local" value={mostrarAte} onChange={e => setMostrarAte(e.target.value)}
                      className={CLS_INPUT} />
                  </Campo>
                </div>
                {mostrarApos && new Date(mostrarApos) > new Date() && (
                  <p className="text-[11px] text-amber-700">
                    Agendada: a notificação e o aviso só saem a partir dessa data (a notificação vai em até 5 minutos depois do horário).
                  </p>
                )}
                <Campo label="Frequência de exibição" hint="passo a passo">
                  <WizardRecorrencia
                    tipo={recTipo} setTipo={setRecTipo}
                    dias={recDias} toggleDia={toggleDiaSemana}
                    intervalo={recIntervalo} setIntervalo={setRecIntervalo}
                  />
                </Campo>
              </div>
            )}
          </div>

          {erro && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700" role="alert">{erro}</p>
          )}
        </div>

        <div className="px-5 py-3 border-t border-gray-100 bg-gray-50/40 flex items-center justify-end gap-2">
          <button type="button" onClick={onFechar}
            className="px-3 py-2 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50">
            Cancelar
          </button>
          <button type="submit" disabled={salvando}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-semibold text-white">
            {salvando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            {editar ? 'Salvar alterações' : 'Enviar pendência'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Campo({ label, hint, children }) {
  return (
    <div>
      <label className="block text-[11.5px] font-semibold text-gray-700 mb-1">
        {label}
        {hint && <span className="ml-1 text-[10.5px] text-gray-400 font-normal">· {hint}</span>}
      </label>
      {children}
    </div>
  );
}

function ModalRespostas({ pendencia, respostas, texto, setTexto, enviando, onEnviar, onResolver, onFechar }) {
  const fimRef = useRef(null);
  useEffect(() => { fimRef.current?.scrollIntoView({ block: 'nearest' }); }, [respostas]);
  const escopo = escopoDe(pendencia);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={onFechar}>
      <div onClick={e => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
        <div className="px-5 py-3 border-b border-gray-100 flex items-center gap-3">
          <MessageSquare className="h-4 w-4 text-blue-500 flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <h2 className="text-[13.5px] font-bold text-gray-900 truncate">{pendencia.titulo}</h2>
            <p className="text-[10.5px] text-gray-500 truncate">
              {escopo.label} · para {resumoDestinatarios(pendencia)}
            </p>
          </div>
          <ChipSituacao pendencia={pendencia} />
          {pendencia.status === 'aberta' && (
            <button onClick={onResolver}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white flex-shrink-0">
              <CheckCircle2 className="h-3 w-3" />
              Resolver
            </button>
          )}
          <button onClick={onFechar} className="text-gray-400 hover:text-gray-700 p-1 rounded hover:bg-gray-100 flex-shrink-0">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 bg-gray-50/40">
          {pendencia.descricao && (
            <p className="mb-3 rounded-lg border border-gray-200 bg-white px-3 py-2 text-[12px] text-gray-700 whitespace-pre-wrap break-words">
              {pendencia.descricao}
            </p>
          )}
          <ListaAnexos anexos={svc.anexosDaPendencia(pendencia)} className="mb-3" />
          <ConversaPendencia respostas={respostas} lado="admin" vazio="Nenhuma mensagem ainda. O cliente responde pelo portal." />
          <div ref={fimRef} />
        </div>

        <div className="p-3 border-t border-gray-100 flex gap-2">
          <textarea value={texto} onChange={e => setTexto(e.target.value)}
            placeholder="Escreva sua mensagem... (Ctrl+Enter envia)"
            rows={2}
            onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onEnviar(); }}
            className="flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 resize-none" />
          <button onClick={onEnviar} disabled={enviando || !texto.trim()}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3 self-stretch text-xs font-semibold text-white">
            {enviando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Enviar'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Wizard de recorrência: 2 passos ────────────────────────
// Step 1 (sempre visível): escolha do tipo via cards
// Step 2 (só se tipo precisa de detalhe): dias da semana OU intervalo
function WizardRecorrencia({ tipo, setTipo, dias, toggleDia, intervalo, setIntervalo }) {
  const passo1Concluido = !!tipo;
  const precisaPasso2 = tipo === 'dias_semana' || tipo === 'intervalo';
  const passo2Concluido = tipo === 'dias_semana' ? dias.length > 0
                        : tipo === 'intervalo'   ? Number(intervalo) >= 1
                        : false;

  return (
    <div className="space-y-2">
      {/* Passo 1 — tipo */}
      <PassoBox numero={1} titulo="Escolha a frequência"
        concluido={passo1Concluido}
        resumo={passo1Concluido ? svc.RECORRENCIA_OPCOES.find(o => o.key === tipo)?.label : null}>
        <div className="grid grid-cols-2 gap-2">
          {svc.RECORRENCIA_OPCOES.map(opt => (
            <button key={opt.key} type="button"
              onClick={() => setTipo(opt.key)}
              className={`text-left rounded-lg border p-2.5 transition-colors ${
                tipo === opt.key
                  ? 'border-blue-500 bg-blue-50/70 ring-2 ring-blue-100'
                  : 'border-gray-200 bg-white hover:bg-gray-50/60 hover:border-gray-300'
              }`}>
              <p className={`text-[12.5px] font-semibold ${tipo === opt.key ? 'text-blue-700' : 'text-gray-800'}`}>
                {opt.label}
              </p>
              <p className="text-[10px] text-gray-500 mt-0.5 leading-tight">{opt.hint}</p>
            </button>
          ))}
        </div>
      </PassoBox>

      {/* Passo 2 — detalhe (só pra dias_semana ou intervalo) */}
      {precisaPasso2 && (
        <PassoBox numero={2}
          titulo={tipo === 'dias_semana' ? 'Selecione os dias da semana' : 'Defina o intervalo'}
          concluido={passo2Concluido}
          resumo={
            tipo === 'dias_semana' && passo2Concluido
              ? dias.map(v => svc.DIAS_SEMANA.find(d => d.v === v)?.label).filter(Boolean).join(', ')
              : tipo === 'intervalo' && passo2Concluido
              ? `a cada ${intervalo} dia(s)`
              : null
          }>
          {tipo === 'dias_semana' && (
            <div>
              <p className="text-[11px] text-gray-500 mb-2">Marque os dias em que a pendência deve aparecer:</p>
              <div className="flex flex-wrap gap-1.5">
                {svc.DIAS_SEMANA.map(d => (
                  <button key={d.v} type="button"
                    onClick={() => toggleDia(d.v)}
                    className={`h-9 w-12 text-[12px] font-semibold rounded-lg border transition-colors ${
                      dias.includes(d.v)
                        ? 'bg-blue-600 border-blue-700 text-white shadow-sm'
                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50 hover:border-gray-300'
                    }`}>
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {tipo === 'intervalo' && (
            <div>
              <p className="text-[11px] text-gray-500 mb-2">A pendência reaparece após esse número de dias da última exibição:</p>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[13px] text-gray-700 font-medium">A cada</span>
                <input type="number" min="1" max="365"
                  value={intervalo}
                  onChange={e => setIntervalo(e.target.value)}
                  className="h-10 w-24 rounded-lg border border-gray-200 px-3 text-[13px] text-center font-bold focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                <span className="text-[13px] text-gray-700 font-medium">dia(s)</span>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {[1, 7, 15, 30, 60, 90].map(n => (
                  <button key={n} type="button"
                    onClick={() => setIntervalo(n)}
                    className={`h-7 px-2.5 text-[11px] font-semibold rounded border transition-colors ${
                      Number(intervalo) === n
                        ? 'bg-blue-50 border-blue-400 text-blue-700'
                        : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'
                    }`}>
                    {n === 1 ? 'todo dia' : n === 7 ? 'semanal' : n === 15 ? 'quinzenal' : n === 30 ? 'mensal' : `${n} dias`}
                  </button>
                ))}
              </div>
            </div>
          )}
        </PassoBox>
      )}
    </div>
  );
}

// Caixa de um passo do wizard — header com número/título/resumo + conteúdo
function PassoBox({ numero, titulo, resumo, concluido, children }) {
  return (
    <div className={`rounded-xl border ${concluido ? 'border-emerald-200 bg-emerald-50/30' : 'border-gray-200 bg-white'}`}>
      <div className="px-3 py-2 border-b border-gray-100 flex items-center gap-2.5">
        <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold flex-shrink-0 ${
          concluido ? 'bg-emerald-500 text-white' : 'bg-blue-600 text-white'
        }`}>
          {concluido ? <CheckCircle2 className="h-3.5 w-3.5" /> : numero}
        </span>
        <p className="text-[12.5px] font-semibold text-gray-800 flex-1 truncate">{titulo}</p>
        {resumo && (
          <span className="text-[10.5px] text-gray-500 italic truncate max-w-[40%]" title={resumo}>
            {resumo}
          </span>
        )}
      </div>
      <div className="p-3">
        {children}
      </div>
    </div>
  );
}
