// Observações adicionais do recebedor para a CCI (nf_manifestacao.observacao_cliente).
// Salva sozinha: 1 s depois de parar de digitar, ao sair do campo e ao sair da tela.

import { useEffect, useRef, useState } from 'react';
import { MessageSquareText } from 'lucide-react';

const LIMITE = 1000;

export default function ObservacoesNota({ valor = '', readonly, onSalvar }) {
  // rascunho = o que está sendo digitado; null = mostra o que está gravado (assim
  // a mudança feita por outra pessoa aparece sem atropelar quem digita).
  const [rascunho, setRascunho] = useState(null);
  const [estado, setEstado] = useState('');   // '' | salvando | salvo | erro
  const timer = useRef(null);
  const atual = useRef({ rascunho: null, salvo: valor, onSalvar });
  const texto = rascunho ?? valor;
  useEffect(() => {
    atual.current.onSalvar = onSalvar;
    if (atual.current.rascunho === null) atual.current.salvo = valor;
  });

  const digitar = (v) => { atual.current.rascunho = v; setRascunho(v); };

  const salvar = async () => {
    clearTimeout(timer.current);
    const a = atual.current;
    const novo = a.rascunho?.trim();
    if (novo == null || novo === a.salvo.trim()) return true;
    const antes = a.salvo;
    a.salvo = novo;
    setEstado('salvando');
    try { await a.onSalvar(novo); setEstado('salvo'); return true; } catch {
      if (a.salvo === novo) a.salvo = antes;   // tenta de novo na próxima
      setEstado('erro');
      return false;
    }
  };
  const aoSair = async () => {
    const saiuCom = atual.current.rascunho;
    if (await salvar() && atual.current.rascunho === saiuCom) digitar(null);
  };
  const salvarRef = useRef(salvar);
  useEffect(() => { salvarRef.current = salvar; });
  useEffect(() => () => { salvarRef.current(); }, []);

  if (readonly && !valor.trim()) return null;
  return (
    <section className="rounded-2xl border border-gray-200/60 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-900">
      <div className="flex items-center gap-2">
        <MessageSquareText className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
        <label htmlFor="obs-nota" className="flex-1 text-sm font-semibold text-gray-900 dark:text-gray-100">Observações adicionais</label>
        <span role="status" className={`text-[11px] ${estado === 'erro' ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-gray-500 dark:text-gray-400'}`}>
          {{ salvando: 'Salvando…', salvo: 'Salvo', erro: 'Não foi salvo' }[estado]}
        </span>
      </div>
      {readonly ? (
        <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-gray-300">{valor}</p>
      ) : (
        <>
          <p id="obs-nota-ajuda" className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">Algo sobre o recebimento que a CCI precisa saber? (opcional)</p>
          <textarea id="obs-nota" rows={3} maxLength={LIMITE} value={texto} aria-describedby="obs-nota-ajuda"
            placeholder="Ex.: faltou uma caixa, mercadoria avariada, troca combinada com o vendedor"
            onChange={(e) => {
              digitar(e.target.value); setEstado('');
              clearTimeout(timer.current); timer.current = setTimeout(() => salvarRef.current(), 1000);
            }}
            onBlur={aoSair}
            className="mt-2 w-full rounded-lg border border-gray-200 bg-white p-3 text-base text-gray-900 placeholder:text-sm placeholder:text-gray-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:border-white/10 dark:bg-slate-800 dark:text-gray-100 dark:focus:ring-blue-900/40 sm:text-sm" />
          {texto.length > LIMITE - 100 && <p className="text-right text-[11px] tabular-nums text-gray-500">{texto.length}/{LIMITE}</p>}
        </>
      )}
    </section>
  );
}
