// Há quanto tempo a nota espera: cinza no mesmo dia, amarelo com 1–2 dias, vermelho com 3 ou mais.
// neutro: só informa (filas que não dependem da CCI).

import { Clock } from 'lucide-react';

const COR = {
  hoje:     'bg-gray-100 text-gray-600 dark:bg-white/[0.06] dark:text-gray-300',
  atencao:  'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  atrasada: 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300',
};

export default function SeloEspera({ espera, neutro = false, titulo }) {
  if (!espera) return <span className="text-gray-400">—</span>;
  return (
    <span title={titulo} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold tabular-nums whitespace-nowrap ${COR[neutro ? 'hoje' : espera.nivel]}`}>
      <Clock className="h-3 w-3" /> {espera.texto}
    </span>
  );
}
