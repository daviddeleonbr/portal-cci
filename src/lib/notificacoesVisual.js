// Ícone e cor das notificações por tipo e por origem — usados no sino e no aviso
// que aparece embaixo da tela (AvisosNotificacao).
import { Info, AlertTriangle, CircleAlert, CircleCheck, ArrowUpRight, ArrowDownLeft, FileText, Receipt, ListChecks,
  Coins, ClipboardCheck, Megaphone, MessageSquareWarning } from 'lucide-react';

export const COR_TIPO = {
  info:    { Icon: Info,         color: 'text-blue-500',    bg: 'bg-blue-50' },
  sucesso: { Icon: CircleCheck,  color: 'text-emerald-500', bg: 'bg-emerald-50' },
  aviso:   { Icon: AlertTriangle,color: 'text-amber-500',   bg: 'bg-amber-50' },
  erro:    { Icon: CircleAlert,  color: 'text-red-500',     bg: 'bg-red-50' },
};

// De onde veio a notificação — pelo link (vale também p/ as antigas).
export const ORIGENS = [
  { key: 'contas_pagar', label: 'Contas a pagar', Icon: ArrowUpRight, re: /\/bpo\/contas-pagar/ },
  { key: 'contas_receber', label: 'Contas a receber', Icon: ArrowDownLeft, re: /\/bpo\/contas-receber/ },
  { key: 'notas', label: 'Notas fiscais', Icon: FileText, re: /\/notas-fiscais|\/fiscal\/manifestacao/ },
  { key: 'outras_contas', label: 'Outras contas', Icon: Receipt, re: /\/outras-contas/ },
  { key: 'tarefas', label: 'Tarefas', Icon: ListChecks, re: /\/tarefas/ },
  { key: 'pendencias', label: 'Pendências', Icon: MessageSquareWarning, re: /\/pendencias/ },
  { key: 'sangrias', label: 'Sangrias', Icon: Coins, re: /\/sangrias/ },
  { key: 'fechamento_caixa', label: 'Fechamento de caixa', Icon: ClipboardCheck, re: /\/fechamento-caixa|\/conferencia-recebimentos/ },
];
export const ORIGEM_GERAL = { key: 'geral', label: 'Avisos da CCI', Icon: Megaphone };
export function origemDe(n) {
  return ORIGENS.find(o => o.re.test(n?.link || '')) || ORIGEM_GERAL;
}
