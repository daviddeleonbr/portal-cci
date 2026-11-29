// Chat de IA sobre um relatório montado na tela (estilo messenger) — só admin.
// Genérico: usado pelo Fluxo de Caixa (ChatFluxoIa) e pela DRE (ChatDreIa).
// Botão flutuante no canto da tela; abre uma janela de conversa sobre o
// relatório JÁ MONTADO (os números vêm do `contexto`, sem nova consulta ao
// ERP). A IA também gera relatórios .xlsx/.pdf, que aparecem como cartões com
// botão de download na conversa.
// Se o relatório for montado de novo (ou os filtros mudarem), a conversa
// recomeça — as respostas antigas falariam de outros números.
//
// config: { nomeAssistente, rotuloBotao, tituloBotao, oQueLi, placeholder,
//   rodape, avisoMudou, sugestoesEmpresa[], sugestoesRede[],
//   rotulosFerramenta: { nome: 'Consultando…' },
//   montarSystem(contexto) → system, perguntar({ ctx, system, historico, signal, onTexto, onFerramenta, onRelatorio }) }

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bot, Download, FileSpreadsheet, FileText, Loader2, Maximize2, MessageCircle, Minimize2,
  RotateCcw, SendHorizontal, Sparkles, Square, X,
} from 'lucide-react';
import Markdown from '../ui/Markdown';
import { baixarRelatorio } from '../../utils/fluxoCaixa/relatorioChat';

let seq = 0;
const novoId = () => `m${Date.now()}-${seq++}`;

export default function ChatRelatorioIa({ contexto, disponivel, config }) {
  const { montarSystem, perguntar, rotulosFerramenta = {} } = config;
  const [aberto, setAberto] = useState(false);
  const [expandido, setExpandido] = useState(false);
  const [mensagens, setMensagens] = useState([]); // { id, papel:'usuario'|'ia'|'aviso', texto, ferramentas:[], relatorios:[], erro, pendente }
  const [entrada, setEntrada] = useState('');
  const [enviando, setEnviando] = useState(false);
  const historicoRef = useRef([]);   // mensagens da API (com thinking/tool_use)
  const abortRef = useRef(null);
  const fimRef = useRef(null);
  const inputRef = useRef(null);

  // Snapshot + system: recalculados só quando o relatório muda.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- config é estática por tela
  const system = useMemo(() => (disponivel && contexto ? montarSystem(contexto) : null), [contexto, disponivel]);

  // Relatório mudou → recomeça a conversa (avisando, se já havia conversa).
  const primeiroSystem = useRef(true);
  useEffect(() => {
    if (primeiroSystem.current) { primeiroSystem.current = false; return; }
    abortRef.current?.abort();
    historicoRef.current = [];
    setEnviando(false);
    setMensagens(ms => (ms.some(m => m.papel !== 'aviso')
      ? [{ id: novoId(), papel: 'aviso', texto: config.avisoMudou || 'Os dados mudaram — comecei uma conversa nova com os números atualizados.' }]
      : ms));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- config é estática por tela
  }, [system]);

  useEffect(() => { fimRef.current?.scrollIntoView({ block: 'end' }); }, [mensagens, aberto]);
  useEffect(() => { if (aberto) setTimeout(() => inputRef.current?.focus(), 120); }, [aberto]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const atualizaIa = (id, fn) => setMensagens(ms => ms.map(m => (m.id === id ? { ...m, ...fn(m) } : m)));

  const enviar = async (textoBruto) => {
    const texto = String(textoBruto ?? entrada).trim();
    if (!texto || enviando || !system) return;
    setEntrada('');
    const idIa = novoId();
    setMensagens(ms => [...ms,
      { id: novoId(), papel: 'usuario', texto },
      { id: idIa, papel: 'ia', texto: '', ferramentas: [], relatorios: [], pendente: true }]);
    setEnviando(true);
    historicoRef.current.push({ role: 'user', content: texto });
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await perguntar({
        ctx: contexto, system, historico: historicoRef.current, signal: ctrl.signal,
        onTexto: (d) => atualizaIa(idIa, m => ({ texto: m.texto + d })),
        onFerramenta: ({ nome }) => atualizaIa(idIa, m => ({ texto: m.texto && !/\n\n$/.test(m.texto) ? `${m.texto}\n\n` : m.texto, ferramentas: [...m.ferramentas, nome] })),
        onRelatorio: (rel) => atualizaIa(idIa, m => ({ relatorios: [...m.relatorios, rel] })),
      });
    } catch (e) {
      if (e?.name === 'AbortError') atualizaIa(idIa, m => ({ texto: m.texto || '_Resposta interrompida._' }));
      else atualizaIa(idIa, () => ({ erro: e.message || 'Erro ao falar com a IA.' }));
    } finally {
      atualizaIa(idIa, () => ({ pendente: false }));
      setEnviando(false);
      abortRef.current = null;
    }
  };

  const novaConversa = () => {
    abortRef.current?.abort();
    historicoRef.current = [];
    setMensagens([]);
    setEnviando(false);
  };

  const sugestoes = (contexto?.modoRede ? config.sugestoesRede : config.sugestoesEmpresa) || [];
  const vazio = !mensagens.some(m => m.papel !== 'aviso');

  if (!disponivel) return null;

  return (
    <div className="no-print">
      {/* Botão flutuante */}
      <AnimatePresence>
        {!aberto && (
          <motion.button initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.8, opacity: 0 }}
            onClick={() => setAberto(true)} title={config.tituloBotao}
            className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 py-3 pl-3.5 pr-4 text-sm font-semibold text-white shadow-lg shadow-teal-900/20 hover:shadow-xl hover:brightness-105">
            <MessageCircle className="h-5 w-5" /> {config.rotuloBotao}
            {mensagens.some(m => m.papel === 'ia') && <span className="h-2 w-2 rounded-full bg-amber-300" />}
          </motion.button>
        )}
      </AnimatePresence>

      {/* Janela de conversa */}
      <AnimatePresence>
        {aberto && (
          <motion.div initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className={`fixed z-50 flex flex-col overflow-hidden bg-white shadow-2xl ring-1 ring-black/10 dark:bg-slate-900 dark:ring-white/10
              inset-0 sm:inset-auto sm:bottom-5 sm:right-5 sm:rounded-2xl
              ${expandido ? 'sm:h-[calc(100vh-40px)] sm:w-[min(860px,calc(100vw-40px))]' : 'sm:h-[min(640px,calc(100vh-40px))] sm:w-[420px]'}`}>
            {/* Cabeçalho */}
            <header className="flex items-center gap-3 bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-3 text-white">
              <div className="relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-white/20">
                <Bot className="h-5 w-5" />
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-300 ring-2 ring-teal-600" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{config.nomeAssistente}</p>
                <p className="truncate text-[11px] text-white/80">{contexto?.titulo} · {contexto?.periodoLabel}</p>
              </div>
              <button onClick={novaConversa} title="Nova conversa" className="rounded-lg p-1.5 hover:bg-white/15"><RotateCcw className="h-4 w-4" /></button>
              <button onClick={() => setExpandido(v => !v)} title={expandido ? 'Reduzir' : 'Expandir'} className="hidden rounded-lg p-1.5 hover:bg-white/15 sm:block">
                {expandido ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
              <button onClick={() => setAberto(false)} title="Fechar" className="rounded-lg p-1.5 hover:bg-white/15"><X className="h-4 w-4" /></button>
            </header>

            {/* Mensagens */}
            <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 px-3 py-4 dark:bg-slate-950/40">
              {vazio && (
                <div className="px-1 pt-2">
                  <div className="mb-3 flex items-start gap-2">
                    <AvatarIa />
                    <div className="rounded-2xl rounded-tl-md bg-white px-3.5 py-2.5 text-[13px] leading-relaxed text-gray-700 shadow-sm ring-1 ring-black/5 dark:bg-slate-800 dark:text-gray-200">
                      Oi! Eu li {config.oQueLi}{contexto?.modoRede ? ' da rede' : ''} ({contexto?.periodoLabel}).
                      Pergunte o que quiser sobre ele — e se precisar, eu gero um <strong>PDF</strong> ou uma <strong>planilha Excel</strong> com os dados.
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pl-9">
                    {sugestoes.map(s => (
                      <button key={s} onClick={() => enviar(s)}
                        className="rounded-full border border-teal-200 bg-white px-3 py-1.5 text-left text-[12px] text-teal-700 hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-800 dark:text-teal-300">
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {mensagens.map(m => {
                if (m.papel === 'aviso') {
                  return <p key={m.id} className="mx-auto max-w-[90%] rounded-full bg-amber-50 px-3 py-1 text-center text-[11px] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">{m.texto}</p>;
                }
                if (m.papel === 'usuario') {
                  return (
                    <div key={m.id} className="flex justify-end">
                      <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-md bg-teal-600 px-3.5 py-2 text-[13px] leading-relaxed text-white shadow-sm">{m.texto}</div>
                    </div>
                  );
                }
                return <BolhaIa key={m.id} m={m} rotulos={rotulosFerramenta} />;
              })}
              <div ref={fimRef} />
            </div>

            {/* Entrada */}
            <div className="border-t border-gray-100 bg-white p-2.5 dark:border-white/10 dark:bg-slate-900">
              <div className="flex items-end gap-2 rounded-2xl bg-slate-100 px-3 py-1.5 ring-1 ring-inset ring-transparent focus-within:bg-white focus-within:ring-teal-300 dark:bg-slate-800">
                <textarea ref={inputRef} value={entrada} rows={1}
                  onChange={(e) => setEntrada(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); } }}
                  placeholder={config.placeholder}
                  className="max-h-32 min-h-[34px] flex-1 resize-none bg-transparent py-1.5 text-[13px] text-gray-800 outline-none placeholder:text-gray-400 dark:text-gray-100"
                  style={{ height: 'auto' }}
                  onInput={(e) => { e.currentTarget.style.height = 'auto'; e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 128)}px`; }} />
                {enviando ? (
                  <button onClick={() => abortRef.current?.abort()} title="Parar"
                    className="mb-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gray-700 text-white hover:bg-gray-800">
                    <Square className="h-3.5 w-3.5" fill="currentColor" />
                  </button>
                ) : (
                  <button onClick={() => enviar()} disabled={!entrada.trim()} title="Enviar (Enter)"
                    className="mb-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-40">
                    <SendHorizontal className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="mt-1 px-2 text-[10.5px] text-gray-400">{config.rodape}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function AvatarIa() {
  return (
    <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
      <Sparkles className="h-3.5 w-3.5" />
    </div>
  );
}

function BolhaIa({ m, rotulos }) {
  const semConteudo = !m.texto && !m.relatorios.length && !m.erro;
  const ultimaFerr = m.ferramentas[m.ferramentas.length - 1];
  return (
    <div className="flex items-start gap-2">
      <AvatarIa />
      <div className="min-w-0 max-w-[88%] space-y-2">
        {(m.texto || semConteudo) && (
          <div className="rounded-2xl rounded-tl-md bg-white px-3.5 py-2.5 text-[13px] leading-relaxed text-gray-800 shadow-sm ring-1 ring-black/5 dark:bg-slate-800 dark:text-gray-100">
            {m.texto ? <Markdown className="text-[13px]">{m.texto}</Markdown> : <Digitando />}
          </div>
        )}
        {m.pendente && ultimaFerr && (
          <div className="flex items-center gap-1.5 pl-1 text-[11.5px] text-teal-700 dark:text-teal-300">
            <Loader2 className="h-3 w-3 animate-spin" /> {rotulos[ultimaFerr] || 'Trabalhando'}…
          </div>
        )}
        {m.relatorios.map(rel => <CartaoRelatorio key={rel.id} rel={rel} />)}
        {m.erro && (
          <div className="rounded-2xl rounded-tl-md bg-rose-50 px-3.5 py-2 text-[12.5px] text-rose-700 ring-1 ring-rose-100 dark:bg-rose-900/30 dark:text-rose-300">{m.erro}</div>
        )}
      </div>
    </div>
  );
}

function Digitando() {
  return (
    <span className="inline-flex items-center gap-1 py-1">
      {[0, 1, 2].map(i => (
        <motion.span key={i} className="h-1.5 w-1.5 rounded-full bg-teal-500"
          animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} />
      ))}
    </span>
  );
}

function CartaoRelatorio({ rel }) {
  const [erro, setErro] = useState('');
  const xlsx = rel.formato === 'xlsx';
  const Icon = xlsx ? FileSpreadsheet : FileText;
  const baixar = () => {
    setErro('');
    try { baixarRelatorio(rel); } catch (e) { setErro(e.message || 'Falha ao gerar o arquivo.'); }
  };
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white px-3 py-2.5 shadow-sm ring-1 ring-black/5 dark:bg-slate-800">
      <div className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl ${xlsx ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold text-gray-800 dark:text-gray-100">{rel.titulo}</p>
        <p className="truncate text-[11px] text-gray-500">{rel.nomeArquivo} · {rel.secoes.length} seção(ões){rel.totalLinhas ? ` · ${rel.totalLinhas} linhas` : ''}</p>
        {erro && <p className="text-[11px] text-rose-600">{erro}</p>}
      </div>
      <button onClick={baixar}
        className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-teal-700">
        <Download className="h-3.5 w-3.5" /> Baixar
      </button>
    </div>
  );
}
