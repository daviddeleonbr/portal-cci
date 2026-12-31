// Cartões-número da fila da CCI: mostram quanto há em cada etapa e escolhem a lista.

import { AlarmClock, CheckCircle2, FileWarning, PhoneCall, Send, Undo2, UserCheck } from 'lucide-react';

const ICONES = {
  aguardando: <Send className="h-4 w-4" />, prazo: <AlarmClock className="h-4 w-4" />, em_lancamento: <UserCheck className="h-4 w-4" />,
  devolvida: <Undo2 className="h-4 w-4" />, cobrar: <PhoneCall className="h-4 w-4" />, sem_erp: <FileWarning className="h-4 w-4" />,
  lancada: <CheckCircle2 className="h-4 w-4" />,
};

export default function FilaCartoes({ cartoes, ativo, onEscolher }) {
  return (
    <div role="group" aria-label="Etapas das notas" className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2.5 mb-4">
      {cartoes.map(c => {
        const sel = c.id === ativo;
        return (
          <button key={c.id} type="button" aria-pressed={sel} title={c.dica} onClick={() => onEscolher(c.id)}
            className={`text-left rounded-xl border px-3.5 py-3 min-w-0 transition-colors ${sel
              ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900 border-gray-200/70 dark:border-white/10 hover:border-blue-300 dark:hover:border-blue-500/40'}`}>
            <span className={`flex items-center gap-1.5 text-[12.5px] ${sel ? 'text-white' : 'text-gray-600 dark:text-gray-300'}`}>
              <span className="shrink-0">{ICONES[c.id]}</span><span className="truncate">{c.rotulo}</span>
            </span>
            <span className={`block mt-1 text-2xl font-bold tabular-nums ${sel ? 'text-white'
              : c.alerta ? 'text-rose-600 dark:text-rose-400' : 'text-gray-900 dark:text-gray-100'}`}>{c.valor.toLocaleString('pt-BR')}</span>
            <span className={`block mt-0.5 text-[11.5px] truncate ${sel ? 'text-white/90' : 'text-gray-500 dark:text-gray-400'}`}>{c.sub}</span>
          </button>
        );
      })}
    </div>
  );
}
