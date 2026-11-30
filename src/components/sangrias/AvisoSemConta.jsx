import { AlertTriangle } from 'lucide-react';
import { formatCurrency } from '../../utils/format';

// Webposto: parte do apurado veio de sangria lançada SEM conta de destino (em geral
// lançada depois, na retaguarda). Entra no apurado, mas fica sinalizada.
export default function AvisoSemConta({ valor, className = '' }) {
  return (
    <span
      title="Sangria lançada no Webposto sem conta de destino. Ela entra no apurado, mas convém conferir o lançamento."
      className={`flex items-center gap-1 text-[11px] font-medium text-amber-700 font-sans ${className}`}
    >
      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
      {formatCurrency(valor)} sem conta de destino
    </span>
  );
}
