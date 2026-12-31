// Tempo limite de manifestação da nota, nas telas da CCI: a data e quanto falta.
// `prazo` vem de prazoDaNota/descreverPrazo (utils/nfFilaCci).

import { CheckCircle2, Fuel } from 'lucide-react';

const COR = {
  ok:      'text-gray-500 dark:text-gray-400',
  perto:   'text-amber-700 dark:text-amber-300 font-semibold',
  urgente: 'text-rose-700 dark:text-rose-300 font-semibold',
  vencido: 'text-rose-700 dark:text-rose-300 font-semibold',
};

export default function SeloPrazoCci({ prazo, manifestada = false, className = '' }) {
  if (!prazo) {
    return manifestada ? (
      <span className={`inline-flex items-center gap-1 text-[12px] text-emerald-700 dark:text-emerald-400 whitespace-nowrap ${className}`}>
        <CheckCircle2 className="h-3.5 w-3.5" /> Já manifestada
      </span>
    ) : null;
  }
  return (
    <span className={`inline-block text-[12px] leading-tight whitespace-nowrap ${className}`}
      title={`Tempo limite para manifestar: ${prazo.prazoDias} dias da emissão${prazo.combustivel ? ' (combustível)' : ''}. Depois disso a SEFAZ considera a operação confirmada.`}>
      <span className="flex items-center gap-1 text-gray-700 dark:text-gray-200">
        {prazo.titulo}{prazo.combustivel && <Fuel className="h-3 w-3 text-gray-400" aria-label="combustível" />}
      </span>
      <span className={`block mt-0.5 ${COR[prazo.nivel]}`}>{prazo.falta}</span>
    </span>
  );
}
