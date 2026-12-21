// Selo do prazo legal de manifestação na lista de notas do cliente (D36): aparece
// quando faltam até 5 dias (ou o prazo já venceu) numa nota ainda com o cliente.
// O mesmo critério dispara o aviso diário do banco (migration 268).

import { AlarmClock } from 'lucide-react';
import { alertaPrazoManifestacao } from '../../utils/nfManifestacao';

const hojeBR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

export default function SeloPrazoManifestacao({ nota, className = '' }) {
  const a = alertaPrazoManifestacao(nota, hojeBR());
  if (!a) return null;
  const cor = a.urgente
    ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
    : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${cor} ${className}`}
      title="Prazo legal de manifestação: 90 dias da emissão. Confira o recebimento e envie a nota à CCI.">
      <AlarmClock className="h-3 w-3" /> {a.texto}
    </span>
  );
}
