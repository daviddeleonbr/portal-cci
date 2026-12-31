// Painel "Empresas" da fila da CCI: o que falta em cada empresa, agrupado por rede.
// Clicar na empresa filtra a lista de notas (clicar de novo tira o filtro).

import { Fragment } from 'react';
import { AlarmClock, Check } from 'lucide-react';
import SeloEspera from './SeloEspera';
import { esperaDesde, temPendencia } from '../../utils/nfFilaCci';

const COLS = 'grid grid-cols-[minmax(0,1fr)_3.25rem_5.25rem] sm:grid-cols-[minmax(0,1fr)_3.25rem_4rem_3.25rem_5.25rem] items-center gap-x-1 px-4';

export default function FilaEmpresas({ redes, selecionada, onSelecionar, soPendencia, onSoPendencia, agora }) {
  const visiveis = redes
    .map(r => ({ ...r, empresas: soPendencia ? r.empresas.filter(e => temPendencia(e) || e.id === selecionada) : r.empresas }))
    .filter(r => r.empresas.length);
  return (
    <section aria-label="Empresas" className="bg-white dark:bg-slate-900 rounded-xl border border-gray-200/70 dark:border-white/10 overflow-hidden xl:sticky xl:top-20">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Empresas</h2>
        <label className="inline-flex items-center gap-2 text-[12.5px] text-gray-600 dark:text-gray-300 cursor-pointer select-none"
          title="Só empresas com nota a lançar, em lançamento ou com o prazo de manifestação acabando">
          <input type="checkbox" role="switch" checked={soPendencia} onChange={e => onSoPendencia(e.target.checked)} className="peer sr-only" />
          <span className="relative h-5 w-9 rounded-full bg-gray-300 dark:bg-slate-600 peer-checked:bg-blue-600 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-4" />
          Só com pendência
        </label>
      </div>
      <div className={`${COLS} py-2 border-y border-gray-100 dark:border-white/10 text-[11.5px] text-gray-500 dark:text-gray-400`}>
        <span /><span className="text-center">A lançar</span><span className="hidden sm:block text-center">Lançando</span><span className="hidden sm:block text-center">Cobrar</span><span className="text-right">Mais antiga</span>
      </div>
      <div className="max-h-[22rem] xl:max-h-[calc(100vh-12rem)] overflow-y-auto">
        {visiveis.length === 0 && (
          <p className="px-4 py-8 text-center text-[13px] text-gray-500 dark:text-gray-400">
            {soPendencia ? 'Nenhuma empresa com pendência.' : 'Nenhuma empresa nesta seleção.'}
          </p>
        )}
        {visiveis.map(r => (
          <Fragment key={r.chave || 'sem'}>
            <div className="flex items-center justify-between gap-3 px-4 py-1.5 bg-gray-50 dark:bg-white/[0.04] text-[12.5px] text-gray-600 dark:text-gray-300">
              <span className="font-medium truncate">{r.nome}</span>
              {r.aguardando > 0 && <span className="shrink-0 tabular-nums">{r.aguardando} a lançar</span>}
            </div>
            {r.empresas.map(e => {
              const sel = e.id === selecionada;
              return (
                <button key={e.id} type="button" aria-pressed={sel} title={e.cnpj ? `${e.nome} · ${e.cnpj}` : e.nome} onClick={() => onSelecionar(sel ? null : e.id)}
                  className={`${COLS} w-full text-left py-2.5 text-[13px] border-b border-gray-100 dark:border-white/5 transition-colors ${sel
                    ? 'bg-blue-50 dark:bg-blue-500/15 shadow-[inset_3px_0_0_var(--color-blue-600)]' : 'hover:bg-gray-50 dark:hover:bg-white/[0.03]'}`}>
                  <span className="min-w-0">
                    <span className={`block truncate ${temPendencia(e) || sel ? 'font-semibold text-gray-900 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400'}`}>{e.nome}</span>
                    {e.prazo > 0 && (
                      <span title="Prazo de manifestação termina em até 5 dias" className="flex items-center gap-1 mt-0.5 text-[11.5px] font-medium text-rose-700 dark:text-rose-300">
                        <AlarmClock className="h-3 w-3 shrink-0" /> <span className="truncate">{e.prazo} {e.prazo === 1 ? 'nota vencendo' : 'notas vencendo'}</span>
                      </span>
                    )}
                  </span>
                  <span className="text-center">
                    {e.aguardando > 0
                      ? <span className="inline-block min-w-[1.75rem] rounded-md bg-blue-600 px-1.5 py-0.5 font-bold text-white tabular-nums">{e.aguardando}</span>
                      : <Check className="inline h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-label="nada a lançar" />}
                  </span>
                  <span className="hidden sm:block text-center tabular-nums text-gray-700 dark:text-gray-300">{e.em_lancamento || '–'}</span>
                  <span className="hidden sm:block text-center tabular-nums text-gray-700 dark:text-gray-300">{e.cobrar || '–'}</span>
                  <span className="text-right">
                    {e.maisAntiga ? <SeloEspera espera={esperaDesde(e.maisAntiga, agora)} /> : <span className="text-[12px] text-emerald-700 dark:text-emerald-400">Em dia</span>}
                  </span>
                </button>
              );
            })}
          </Fragment>
        ))}
      </div>
    </section>
  );
}
