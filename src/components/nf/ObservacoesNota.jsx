// Observações adicionais do recebedor para a CCI (nf_manifestacao.observacao_cliente).
// Na página fica só um botão (ou o texto já escrito, com "Editar"); a escrita é
// numa janela, em texto corrido (Enter não pula linha).

import { useEffect, useState } from 'react';
import { ChevronRight, Loader2, MessageSquareText, X } from 'lucide-react';

const LIMITE = 1000;
const CARTAO = 'w-full rounded-2xl border border-gray-200/60 bg-white p-4 text-left shadow-sm dark:border-white/10 dark:bg-slate-900';

function JanelaObservacao({ valor, onSalvar, onFechar }) {
  const [texto, setTexto] = useState(valor);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const novo = texto.trim();
  const mudou = novo !== valor.trim();

  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape' && !salvando) onFechar(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onFechar, salvando]);

  const salvar = async () => {
    if (salvando) return;
    if (!mudou) { onFechar(); return; }
    setSalvando(true); setErro('');
    try { await onSalvar(novo); onFechar(); } catch (e) {
      setErro('Não foi possível salvar: ' + (e.message || e));
      setSalvando(false);
    }
  };

  return (
    // No celular fica no alto da tela, para o teclado não cobrir os botões. Tocar
    // fora só fecha se não houver texto para perder.
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-16 sm:items-center sm:pt-4" onClick={mudou || salvando ? undefined : onFechar}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-obs-nota" onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900">
        <div className="flex items-start gap-3 px-4 pt-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400"><MessageSquareText className="h-5 w-5" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <h2 id="titulo-obs-nota" className="text-base font-semibold text-gray-900 dark:text-gray-100">Observação para a CCI</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">Conte algo sobre o recebimento desta nota.</p>
          </div>
          <button type="button" onClick={onFechar} disabled={salvando} aria-label="Fechar"
            className="-mr-2 -mt-1 flex h-10 w-10 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-white/[0.06]"><X className="h-5 w-5" /></button>
        </div>
        <div className="p-4">
          <textarea autoFocus rows={4} maxLength={LIMITE} value={texto} disabled={salvando} aria-labelledby="titulo-obs-nota" enterKeyHint="done"
            placeholder="Ex.: faltou uma caixa, mercadoria avariada…"
            onChange={(e) => setTexto(e.target.value.replace(/\s*\n\s*/g, ' '))}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
            className="block w-full resize-none rounded-xl border border-gray-200 bg-white p-3 text-base text-gray-900 placeholder:text-gray-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:border-white/10 dark:bg-slate-800 dark:text-gray-100 dark:focus:ring-blue-900/40 sm:text-sm" />
          {texto.length > LIMITE - 100 && <p className="mt-1 text-right text-[11px] tabular-nums text-gray-500 dark:text-gray-400">{texto.length}/{LIMITE}</p>}
          {erro && <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-400">{erro}</p>}
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={onFechar} disabled={salvando}
              className="h-11 rounded-xl border border-gray-200 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-gray-300 dark:hover:bg-white/[0.06]">Cancelar</button>
            <button type="button" onClick={salvar} disabled={salvando || !mudou}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40">
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />}{valor && !novo ? 'Apagar observação' : 'Salvar observação'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ObservacoesNota({ valor = '', readonly, onSalvar }) {
  const [aberta, setAberta] = useState(false);
  const tem = !!valor.trim();
  if (readonly && !tem) return null;
  const conteudo = (
    <span className="flex items-center gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400"><MessageSquareText className="h-5 w-5" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">{tem ? 'Observação para a CCI' : 'Adicionar observação'}</span>
        <span className={`mt-0.5 block text-xs ${tem ? `break-words text-gray-700 dark:text-gray-300 ${readonly ? '' : 'line-clamp-2'}` : 'text-gray-500 dark:text-gray-400'}`}>
          {tem ? valor : 'Faltou algo, veio avariado? Avise a CCI (opcional)'}
        </span>
      </span>
      {!readonly && (tem
        ? <span className="shrink-0 text-xs font-semibold text-blue-700 dark:text-blue-400">Editar</span>
        : <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />)}
    </span>
  );
  if (readonly) return <div className={CARTAO}>{conteudo}</div>;
  return (
    <>
      <button type="button" onClick={() => setAberta(true)} className={`${CARTAO} transition-colors hover:bg-gray-50 active:bg-gray-50 dark:hover:bg-white/[0.04]`}>{conteudo}</button>
      {aberta && <JanelaObservacao valor={valor} onSalvar={onSalvar} onFechar={() => setAberta(false)} />}
    </>
  );
}
