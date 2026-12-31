// Lista de notas da fila da CCI (uma linha por nota). Mostra 50 por vez.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, MessageSquareText, UserCheck } from 'lucide-react';
import SeloEspera from './SeloEspera';
import SeloPrazoCci from './SeloPrazoCci';
import { esperaDesde, jaManifestada } from '../../utils/nfFilaCci';
import { CONFERENCIA_CURTA, abaDaNota } from '../../utils/nfManifestacao';
import { formatCurrency } from '../../utils/format';
import { numeroNotaDaChave, formatNumeroNota } from '../../utils/nfe';

const LOTE = 50;
const ETAPA = { cobrar: 'Com o cliente', aguardando: 'A lançar', em_lancamento: 'Em lançamento', devolvida: 'Devolvida' };
const COR_ETIQUETA = {
  cinza: 'bg-gray-100 text-gray-600 dark:bg-white/[0.06] dark:text-gray-300',
  verde: 'bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300',
  amarela: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
  violeta: 'bg-violet-50 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300',
};
function Etiqueta({ cor = 'cinza', titulo, children }) {
  return <span title={titulo} className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap ${COR_ETIQUETA[cor]}`}>{children}</span>;
}
const dataCurta = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }) : '—');

export default function FilaNotas({ notas, fila, nomeRede, mostrarEmpresa, mostrarRede, agora, vazio }) {
  const [limite, setLimite] = useState(LOTE);
  if (!notas.length) return <p className="px-4 py-12 text-center text-sm text-gray-500 dark:text-gray-400">{vazio}</p>;
  const filaDePrazo = fila.id === 'prazo' || fila.id === 'vencidas';
  return (
    <>
      <ul className="divide-y divide-gray-100 dark:divide-white/10">
        {notas.slice(0, limite).map(n => {
          const aba = abaDaNota(n);
          const num = numeroNotaDaChave(n.chave_documento);
          const enviada = aba !== 'cobrar';
          const espera = filaDePrazo ? null : esperaDesde(n[fila.campoTs], agora);
          return (
            <li key={n.id}>
              <Link to={`/admin/fiscal/manifestacao/${n.id}`}
                className="group flex flex-wrap lg:flex-nowrap items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-blue-50/40 dark:hover:bg-blue-500/[0.07] transition-colors">
                {!filaDePrazo && (
                  <span className="w-[4.75rem] shrink-0">
                    {fila.mostrarData
                      ? <span className="text-[12.5px] tabular-nums text-gray-600 dark:text-gray-300" title={fila.ts}>{dataCurta(n[fila.campoTs])}</span>
                      : <SeloEspera espera={espera} neutro={!fila.cobraCci} titulo={`${fila.ts} ${dataCurta(n[fila.campoTs])}`} />}
                  </span>
                )}
                <span className="flex-1 min-w-[12rem]">
                  <span className="block truncate text-[13.5px] font-semibold text-gray-900 dark:text-gray-100">{n.razao_social_fornecedor || 'Fornecedor não informado'}</span>
                  <span className="block mt-0.5 text-[12.5px] text-gray-500 dark:text-gray-400">
                    {mostrarEmpresa && <><span className="text-gray-800 dark:text-gray-200">{n.cliente?.nome || '—'}</span>{' · '}</>}
                    {mostrarRede && nomeRede && <>{nomeRede(n)}{' · '}</>}
                    NF {num != null ? formatNumeroNota(num) : '—'}
                    {enviada && <> · {n.qtdProdutos}{n.itens_informados != null && n.itens_informados !== n.qtdProdutos ? `/${n.itens_informados}` : ''} {n.qtdProdutos === 1 ? 'item' : 'itens'}</>}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5 lg:justify-end lg:max-w-[15rem]">
                  {filaDePrazo && <Etiqueta cor={aba === 'aguardando' ? 'verde' : 'cinza'}>{ETAPA[aba]}</Etiqueta>}
                  {aba === 'em_lancamento' && n.lancamento_iniciado_por_nome && (
                    <Etiqueta cor="violeta" titulo="Quem está lançando"><UserCheck className="h-3 w-3" /> {n.lancamento_iniciado_por_nome}</Etiqueta>
                  )}
                  {n.observacao_cliente?.trim() && (
                    <Etiqueta cor="verde" titulo={n.observacao_cliente}><MessageSquareText className="h-3 w-3" /> Observação</Etiqueta>
                  )}
                  {n.status_portal === 'lancada' && n.lancada_origem === 'erp' && (
                    <Etiqueta titulo="A sincronização encontrou a entrada desta nota no ERP">pelo ERP · {CONFERENCIA_CURTA[n.lancada_conferencia] || '—'}</Etiqueta>
                  )}
                  {enviada && n.status_portal !== 'lancada' && (n.qtdBoleto > 0
                    ? <Etiqueta>{n.qtdBoleto === 1 ? 'Boleto' : `${n.qtdBoleto} boletos`}</Etiqueta>
                    : <Etiqueta cor="amarela">Sem boleto</Etiqueta>)}
                </span>
                <span className="w-[8.75rem] shrink-0"><SeloPrazoCci prazo={n.prazoInfo} manifestada={jaManifestada(n)} /></span>
                <span className="ml-auto w-[6.5rem] shrink-0 text-right text-[13.5px] font-semibold tabular-nums text-gray-900 dark:text-gray-100">{formatCurrency(n.valor)}</span>
                <span className="shrink-0 hidden sm:inline-flex items-center gap-1 rounded-lg border border-blue-600 dark:border-blue-400 px-2.5 py-1.5 text-[12.5px] font-semibold text-blue-700 dark:text-blue-300 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                  Abrir <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-gray-100 dark:border-white/10 text-[12.5px] text-gray-600 dark:text-gray-300">
        <span>{limite < notas.length ? `${limite} de ` : ''}{notas.length} {notas.length === 1 ? 'nota' : 'notas'}</span>
        {limite < notas.length && (
          <button type="button" onClick={() => setLimite(l => l + LOTE)} className="font-semibold text-blue-700 dark:text-blue-300 hover:underline">Mostrar mais {Math.min(LOTE, notas.length - limite)}</button>
        )}
        <span className="font-semibold tabular-nums text-gray-900 dark:text-gray-100">{formatCurrency(notas.reduce((s, n) => s + Number(n.valor || 0), 0))}</span>
      </div>
    </>
  );
}
