// Sino de notificações reutilizável (admin e cliente).
// Mostra contador, dropdown com lista, marca como lida ao clicar, e
// permite "marcar todas como lidas". Polling a cada 60s pra refrescar.
// No computador, a notificação que chega também aparece embaixo, no centro da
// tela (AvisosNotificacao), com um som suave (lib/somNotificacao); no celular quem avisa é o push.

import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, BellRing, CheckCheck, Loader2, Smartphone, Volume2, VolumeX, X } from 'lucide-react';
import { useEhCelular } from '../../hooks/useEhCelular';
import * as notificacoesService from '../../services/notificacoesService';
import * as pushService from '../../services/pushService';
import { useAtualizacaoAutomatica } from '../../hooks/useAtualizacaoAutomatica';
import { sincronizarPermissoes } from '../../lib/auth';
import Toast from './Toast';
import AvisosNotificacao from './AvisosNotificacao';
import { COR_TIPO, ORIGENS, ORIGEM_GERAL, origemDe } from '../../lib/notificacoesVisual';
import { separarNovas } from '../../utils/avisosNotificacao';
import { definirSomLigado, tocarSomNotificacao, useSomLigado } from '../../lib/somNotificacao';
import { useResumoAberto } from '../../lib/resumoAberto';

function tempoRelativo(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  return new Date(iso).toLocaleDateString('pt-BR');
}

export default function NotificacoesBell({ usuarioId, tema = 'admin' }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [naoLidas, setNaoLidas] = useState(0);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const ref = useRef(null);
  const painelRef = useRef(null); // no celular o painel vai num portal (fora de `ref`)
  const [filtro, setFiltro] = useState('todas'); // origem selecionada
  // Celular: a lista abre em TELA INTEIRA (por cima da barra inferior);
  // computador: menu suspenso.
  const celular = useEhCelular();

  // Tela inteira: trava a rolagem da página por trás; Esc fecha
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', esc);
    let antes;
    if (celular) { antes = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    return () => { window.removeEventListener('keydown', esc); if (celular) document.body.style.overflow = antes || ''; };
  }, [open, celular]);

  const carregarContador = useCallback(async () => {
    if (!usuarioId) return;
    try {
      const c = await notificacoesService.contarNaoLidas(usuarioId);
      setNaoLidas(c);
    } catch { /* silent */ }
  }, [usuarioId]);

  const carregarLista = useCallback(async () => {
    if (!usuarioId) return;
    setLoading(true);
    try {
      const lista = await notificacoesService.listarMinhas(usuarioId);
      setItems(lista);
      const semLer = lista.filter(n => !n.lida_em).length;
      setNaoLidas(semLer);
    } catch { /* silent */ }
    finally { setLoading(false); }
  }, [usuarioId]);

  // Aviso na tela (computador): compara as mais recentes com as já conhecidas.
  // A 1ª conferência só registra o que já existia — abrir o portal não mostra aviso.
  const [avisos, setAvisos] = useState([]);
  const conhecidasRef = useRef(null);
  const abertoRef = useRef(false);
  const celularRef = useRef(celular);
  const resumoAberto = useResumoAberto();
  const somPendenteRef = useRef(null); // id da notificação que ainda vai tocar
  useEffect(() => { abertoRef.current = open; if (open) setAvisos([]); }, [open]);
  useEffect(() => { celularRef.current = celular; }, [celular]);
  useEffect(() => { conhecidasRef.current = null; setAvisos([]); }, [usuarioId]);
  const fecharAviso = useCallback((id) => setAvisos(prev => prev.filter(a => a.id !== id)), []);
  const conferirNovas = useCallback(async () => {
    if (!usuarioId) return;
    try {
      const lista = await notificacoesService.listarMinhas(usuarioId);
      const { novas, conhecidas } = separarNovas(conhecidasRef.current, lista);
      conhecidasRef.current = conhecidas;
      const lidas = new Set(lista.filter(n => n.lida_em).map(n => n.id)); // lida em outra aba/aparelho
      const mostrar = abertoRef.current || celularRef.current ? [] : novas;
      if (mostrar.length) somPendenteRef.current = mostrar[mostrar.length - 1].id; // várias juntas = um som
      setAvisos(prev => [...prev.filter(a => !lidas.has(a.id)), ...mostrar]);
    } catch { /* silencioso: confere de novo na próxima */ }
  }, [usuarioId]);

  // O som sai junto com o aviso: com o resumo aberto, os dois esperam ele fechar
  useEffect(() => {
    const id = somPendenteRef.current;
    if (!id || resumoAberto) return;
    somPendenteRef.current = null;
    if (avisos.some(a => a.id === id)) tocarSomNotificacao(id); // lida enquanto esperava: não toca
  }, [avisos, resumoAberto]);

  // Poll inicial + a cada 60s (rede de segurança do tempo real)
  useEffect(() => {
    const conferir = () => { carregarContador(); conferirNovas(); };
    conferir();
    const t = setInterval(conferir, 60_000);
    return () => clearInterval(t);
  }, [carregarContador, conferirNovas]);

  // TEMPO REAL: notificação nova → atualiza o sino e confere as permissões.
  // Se o admin mudou os acessos, a sessão e o token são renovados na hora
  // (menu e rotas liberam sem sair e entrar) e aparece o aviso.
  const portal = tema === 'cliente' ? 'cliente' : 'admin';
  const [avisoAcesso, setAvisoAcesso] = useState(null);
  const aoMudar = useCallback(async () => {
    if (abertoRef.current) carregarLista(); else carregarContador();
    conferirNovas();
    try {
      const r = await sincronizarPermissoes(portal);
      if (r?.mudou && !r.inativo) {
        const partes = [];
        if (r.adicionadas?.length) partes.push(`${r.adicionadas.length} liberado(s)`);
        if (r.removidas?.length) partes.push(`${r.removidas.length} retirado(s)`);
        setAvisoAcesso(`Seus acessos foram atualizados${partes.length ? ` (${partes.join(', ')})` : ''}.`);
      }
    } catch { /* silencioso: tenta de novo na próxima notificação */ }
  }, [portal, carregarLista, carregarContador, conferirNovas]);
  useEffect(() => { if (usuarioId) aoMudar(); }, [usuarioId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!avisoAcesso) return undefined;
    const t = setTimeout(() => setAvisoAcesso(null), 6000);
    return () => clearTimeout(t);
  }, [avisoAcesso]);
  useAtualizacaoAutomatica({
    canal: `notificacoes:${usuarioId || 'x'}`,
    tabelas: [{ table: 'notificacoes', filter: `usuario_id=eq.${usuarioId}` }],
    recarregar: aoMudar,
    ativo: !!usuarioId,
  });

  // Carrega a lista quando abre
  useEffect(() => {
    if (open) carregarLista();
  }, [open, carregarLista]);

  // Click fora pra fechar
  useEffect(() => {
    const onClick = (e) => {
      if (ref.current?.contains(e.target) || painelRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const onClicarNotificacao = async (n) => {
    try {
      if (!n.lida_em) {
        await notificacoesService.marcarComoLida(n.id);
        setItems(prev => prev.map(x => x.id === n.id ? { ...x, lida_em: new Date().toISOString() } : x));
        setNaoLidas(c => Math.max(0, c - 1));
      }
    } catch { /* silent */ }
    if (n.link) {
      setOpen(false);
      navigate(n.link);
    }
  };

  // Aviso da tela: abre a página da notificação; sem link, abre o sino
  const abrirAviso = (n) => {
    fecharAviso(n.id);
    onClicarNotificacao(n);
    if (!n.link) setOpen(true);
  };

  const marcarTodas = async () => {
    if (!usuarioId || naoLidas === 0) return;
    try {
      await notificacoesService.marcarTodasComoLidas(usuarioId);
      const agora = new Date().toISOString();
      setItems(prev => prev.map(x => x.lida_em ? x : { ...x, lida_em: agora }));
      setNaoLidas(0);
    } catch { /* silent */ }
  };

  const corHover = tema === 'cliente' ? 'hover:text-blue-600' : 'hover:text-blue-600';

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(o => !o)}
        title="Notificações"
        className={`relative rounded p-2 text-gray-500 ${corHover} hover:bg-gray-100 transition-colors`}>
        <Bell className="h-5 w-5" />
        {naoLidas > 0 && (
          <span className="absolute top-0.5 right-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold leading-none">
            {naoLidas > 99 ? '99+' : naoLidas}
          </span>
        )}
      </button>

      {/* No celular, portal no <body>: o header (sticky z-30) prenderia a camada
          e a barra inferior (z-45) ficaria por cima da tela inteira. */}
      {(() => { const painel = (
      <AnimatePresence>
        {open && (
          <motion.div
            ref={painelRef}
            role={celular ? 'dialog' : undefined} aria-modal={celular ? 'true' : undefined} aria-label="Notificações"
            initial={celular ? { opacity: 0, y: 24 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={celular ? { opacity: 0, y: 24 } : { opacity: 0, y: -6 }}
            transition={{ duration: celular ? 0.2 : 0.15 }}
            className={celular
              ? 'fixed inset-0 z-[60] flex flex-col bg-white pt-[env(safe-area-inset-top)]'
              : 'absolute right-0 top-full mt-2 w-[420px] max-w-[calc(100vw-1.5rem)] bg-white rounded-xl border border-gray-200/70 shadow-xl z-50 overflow-hidden'}
          >
            {/* Header */}
            <div className={`flex items-center justify-between gap-2 border-b border-gray-100 ${celular ? 'shrink-0 px-4 h-16' : 'px-4 py-3'}`}>
              <div className="min-w-0">
                <p className={`font-semibold text-gray-900 ${celular ? 'text-lg' : 'text-[14px]'}`}>Notificações</p>
                <p className={`text-gray-400 ${celular ? 'text-xs' : 'text-[10.5px]'}`}>
                  {naoLidas > 0 ? `${naoLidas} não lida${naoLidas === 1 ? '' : 's'}` : 'Tudo em dia'}
                </p>
              </div>
              <div className="flex items-center gap-1">
                {naoLidas > 0 && (
                  <button onClick={marcarTodas}
                    className={`inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 font-medium ${celular ? 'h-10 px-2 text-sm' : 'text-[11px]'}`}>
                    <CheckCheck className={celular ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
                    Marcar todas
                  </button>
                )}
                {celular && (
                  <button onClick={() => setOpen(false)} aria-label="Fechar notificações"
                    className="h-10 w-10 -mr-2 flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100">
                    <X className="h-5 w-5" />
                  </button>
                )}
              </div>
            </div>

            {/* Filtro por origem (só aparece com mais de uma origem na lista) */}
            {(() => {
              const presentes = [...ORIGENS, ORIGEM_GERAL]
                .map(o => ({ ...o, total: items.filter(n => origemDe(n).key === o.key).length, novas: items.filter(n => !n.lida_em && origemDe(n).key === o.key).length }))
                .filter(o => o.total > 0);
              if (presentes.length < 2) return null;
              const chip = (key, label, novas, Icon) => {
                const on = filtro === key;
                return (
                  <button key={key} type="button" onClick={() => setFiltro(key)} aria-pressed={on}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 ${celular ? 'h-9 text-[13px]' : 'h-7 text-[11.5px]'} font-medium ring-1 ring-inset transition ${on ? 'bg-blue-600 text-white ring-blue-600' : 'bg-white text-gray-700 ring-gray-200 hover:bg-gray-50'}`}>
                    {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
                    {label}
                    {novas > 0 && <span className={`min-w-[18px] rounded-full px-1 text-center text-[10px] font-bold leading-[18px] ${on ? 'bg-white/25 text-white' : 'bg-red-500 text-white'}`}>{novas}</span>}
                  </button>
                );
              };
              return (
                <div className="shrink-0 border-b border-gray-100">
                  <div className="flex gap-1.5 overflow-x-auto px-4 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {chip('todas', 'Todas', naoLidas, null)}
                    {presentes.map(o => chip(o.key, o.label, o.novas, o.Icon))}
                  </div>
                </div>
              );
            })()}

            {/* Lista */}
            <div className={celular ? 'flex-1 overflow-y-auto overscroll-contain' : 'max-h-[min(600px,70vh)] overflow-y-auto overscroll-contain'}>
              {loading && items.length === 0 ? (
                <div className="py-10 flex items-center justify-center text-gray-400 gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span className="text-xs">Carregando...</span>
                </div>
              ) : (filtro === 'todas' ? items : items.filter(n => origemDe(n).key === filtro)).length === 0 ? (
                <div className="py-10 text-center px-4">
                  <Bell className="h-8 w-8 text-gray-300 mx-auto mb-2" />
                  <p className="text-[12.5px] text-gray-500">Nenhuma notificação por enquanto.</p>
                </div>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {(filtro === 'todas' ? items : items.filter(n => origemDe(n).key === filtro)).map(n => {
                    const cor = COR_TIPO[n.tipo] || COR_TIPO.info;
                    const origem = origemDe(n);
                    const IconeOrigem = origem.Icon;
                    const Icone = cor.Icon;
                    const naoLida = !n.lida_em;
                    return (
                      <li key={n.id}>
                        <button onClick={() => onClicarNotificacao(n)}
                          className={`w-full flex items-start gap-3 px-4 ${celular ? 'py-4' : 'py-3'} text-left hover:bg-gray-50 transition-colors ${
                            naoLida ? 'bg-blue-50/30' : ''
                          }`}>
                          <div className={`rounded-lg ${cor.bg} p-1.5 flex-shrink-0 mt-0.5`}>
                            <Icone className={`h-3.5 w-3.5 ${cor.color}`} />
                          </div>
                          <div className="flex-1 min-w-0">
                            {/* de onde veio */}
                            <p className={`mb-0.5 inline-flex items-center gap-1 font-semibold uppercase tracking-wide text-blue-700 ${celular ? 'text-[10.5px]' : 'text-[10px]'}`}>
                              <IconeOrigem className="h-3 w-3" aria-hidden="true" /> {origem.label}
                            </p>
                            <div className="flex items-baseline gap-2">
                              <p className={`${celular ? 'text-sm' : 'text-[13px] truncate'} ${naoLida ? 'font-semibold text-gray-900' : 'font-medium text-gray-700'}`}>
                                {n.titulo}
                              </p>
                              <span className={`ml-auto text-gray-400 flex-shrink-0 ${celular ? 'text-xs' : 'text-[10px]'}`}>{tempoRelativo(n.created_at)}</span>
                            </div>
                            {n.mensagem && (
                              <p className={`text-gray-600 mt-0.5 ${celular ? 'text-[13px] leading-snug line-clamp-4' : 'text-[12px] leading-snug line-clamp-3'}`}>{n.mensagem}</p>
                            )}
                          </div>
                          {naoLida && (
                            <span className="h-2 w-2 rounded-full bg-blue-500 flex-shrink-0 mt-2" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Push neste aparelho (no celular, acima da barra de gestos) */}
            <div className={celular ? 'shrink-0 pb-[env(safe-area-inset-bottom)] bg-gray-50/70' : ''}>
              {!celular && <SomNotificacao />}
              <PushAparelho usuarioId={usuarioId} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      ); return celular && typeof document !== 'undefined' ? createPortal(painel, document.body) : painel; })()}
      {!celular && <AvisosNotificacao avisos={avisos} esperar={resumoAberto} onAbrir={abrirAviso} onFechar={fecharAviso} onVerTodas={() => setOpen(true)} />}
      <Toast show={!!avisoAcesso} type="success" message={avisoAcesso} onClose={() => setAvisoAcesso(null)} />
    </div>
  );
}

// Rodapé do sino (computador): liga/desliga o som do aviso na tela
function SomNotificacao() {
  const ligado = useSomLigado();
  const Icone = ligado ? Volume2 : VolumeX;
  return (
    <div className="flex items-center gap-3 border-t border-gray-100 bg-gray-50/70 px-4 py-3">
      <Icone className={`h-4 w-4 shrink-0 ${ligado ? 'text-blue-600' : 'text-gray-400'}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-medium text-gray-900">Som ao chegar notificação</p>
        <p className="text-[10.5px] text-gray-500">{ligado ? 'Toca com o portal aberto' : 'Desligado neste computador'}</p>
      </div>
      <button type="button" role="switch" aria-checked={ligado} onClick={() => definirSomLigado(!ligado)}
        aria-label="Som ao chegar notificação"
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${ligado ? 'bg-blue-600' : 'bg-gray-300'}`}>
        <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${ligado ? 'translate-x-5' : 'translate-x-0.5'}`} />
      </button>
    </div>
  );
}

// Rodapé do sino: liga/desliga o push NESTE dispositivo (celular ou computador).
// Sempre aparece — quando não dá pra ativar, explica o motivo.
function PushAparelho({ usuarioId }) {
  const [st, setSt] = useState('carregando');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);

  useEffect(() => {
    let vivo = true;
    pushService.estado(usuarioId).then(e => { if (vivo) setSt(e); }).catch(() => { if (vivo) setSt('indisponivel'); });
    return () => { vivo = false; };
  }, [usuarioId]);

  const alternar = async () => {
    setOcupado(true); setErro(null);
    try {
      if (st === 'ativo') { await pushService.desativar(usuarioId); setSt('inativo'); }
      else { await pushService.ativar(usuarioId); setSt('ativo'); }
    } catch (e) {
      setErro(e.message || 'Não foi possível ativar.');
      if (typeof Notification !== 'undefined' && Notification.permission === 'denied') setSt('negado');
    } finally { setOcupado(false); }
  };

  const aviso = (Icone, cor, texto) => (
    <p className="flex items-start gap-2 text-[11.5px] text-gray-600">
      <Icone className={`h-4 w-4 mt-0.5 shrink-0 ${cor}`} />
      <span>{texto}</span>
    </p>
  );
  return (
    <div className="border-t border-gray-100 bg-gray-50/70 px-4 py-3">
      {st === 'carregando' ? (
        aviso(Loader2, 'text-gray-400 animate-spin', 'Verificando notificações neste dispositivo…')
      ) : st === 'indisponivel' ? (
        aviso(BellRing, 'text-gray-400', 'Este navegador não recebe notificações. Use o Chrome, o Edge ou o app instalado.')
      ) : st === 'sem_sw' ? (
        aviso(BellRing, 'text-gray-400', <>Notificações ainda não disponíveis aqui. Se apareceu o aviso de <strong>nova versão</strong>, atualize o app; senão, recarregue a página. (No ambiente de desenvolvimento elas não funcionam.)</>)
      ) : st === 'precisa_instalar' ? (
        <p className="flex items-start gap-2 text-[11.5px] text-gray-600">
          <Smartphone className="h-4 w-4 mt-0.5 shrink-0 text-gray-500" />
          <span>Para receber no iPhone, instale o app: toque em <strong>Compartilhar</strong> e em <strong>Adicionar à Tela de Início</strong>, e abra por lá.</span>
        </p>
      ) : st === 'negado' ? (
        <p className="flex items-start gap-2 text-[11.5px] text-gray-600">
          <BellRing className="h-4 w-4 mt-0.5 shrink-0 text-amber-500" />
          <span>As notificações estão bloqueadas para o portal. Libere nas configurações do navegador ou do celular.</span>
        </p>
      ) : (
        <div className="flex items-center gap-3">
          <BellRing className={`h-4 w-4 shrink-0 ${st === 'ativo' ? 'text-blue-600' : 'text-gray-400'}`} />
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-medium text-gray-900">Receber neste dispositivo</p>
            <p className="text-[10.5px] text-gray-500">{st === 'ativo' ? 'Ativo neste dispositivo' : 'Avisos do BPO mesmo com o portal fechado'}</p>
          </div>
          <button type="button" role="switch" aria-checked={st === 'ativo'} onClick={alternar} disabled={ocupado}
            aria-label="Receber notificações neste dispositivo"
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${st === 'ativo' ? 'bg-blue-600' : 'bg-gray-300'}`}>
            {ocupado
              ? <Loader2 className="mx-auto h-3.5 w-3.5 animate-spin text-white" />
              : <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${st === 'ativo' ? 'translate-x-5' : 'translate-x-0.5'}`} />}
          </button>
        </div>
      )}
      {erro && <p className="mt-2 text-[11px] text-red-600">{erro}</p>}
    </div>
  );
}
