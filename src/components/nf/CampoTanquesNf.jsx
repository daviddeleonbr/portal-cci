// Combustível na nota (migration 278, D43): litros que entraram em cada tanque da
// unidade (CampoTanquesNf) e a escolha do combustível sem digitar (EscolhaCombustivel).
// Regras em utils/nfTanques.js.
import { ChevronRight, Fuel } from 'lucide-react';
import { compararLitros, fmtLitros, mascaraLitros, passaDaCapacidade, totalLitros } from '../../utils/nfTanques';
import { valorUnitario } from '../../utils/nfEnvioCertificado';

const reais = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 4 });

// litrosNota: litros do item na nota (null na conferência cega ou quando não dá para saber).
export default function CampoTanquesNf({ valor, onChange, disabled = false, idBase = 'tq', litrosNota = null, valorNota = null }) {
  const total = totalLitros(valor);
  const comparacao = compararLitros(total, litrosNota);
  const unitario = valorNota != null ? valorUnitario(valorNota, total) : null;
  // O milhar entra enquanto digita: o cursor fica com os mesmos caracteres à direita dele.
  const mudar = (codigo, campo) => {
    const texto = mascaraLitros(campo.value);
    const direita = campo.value.slice(campo.selectionStart ?? campo.value.length).replace(/\./g, '').length;
    onChange(valor.map(t => (t.codigo === codigo ? { ...t, litros: texto } : t)));
    requestAnimationFrame(() => {
      if (document.activeElement !== campo) return;
      let pos = campo.value.length;
      for (let n = direita; n > 0 && pos > 0; pos--) if (campo.value[pos - 1] !== '.') n--;
      if (campo.value[pos - 1] === '.') pos--;   // antes do ponto, senão o apagar só tira o ponto
      campo.setSelectionRange(pos, pos);
    });
  };

  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">Quantos litros entraram em cada tanque?</legend>
      <ul className="overflow-hidden rounded-xl border border-gray-200 dark:border-white/10 divide-y divide-gray-100 dark:divide-white/10">
        {valor.map(t => {
          const id = `${idBase}-${t.codigo}`;
          const acima = passaDaCapacidade(t);
          return (
            <li key={t.codigo} className="px-3 py-2.5">
              <div className="flex items-center gap-3">
                <label htmlFor={id} className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{t.nome}</span>
                  {t.capacidade != null && <span className="block text-[12px] text-gray-600 dark:text-gray-400">Cabe até {fmtLitros(t.capacidade)}</span>}
                </label>
                <div className="flex h-11 w-36 shrink-0 items-center rounded-lg border border-gray-300 dark:border-white/15 bg-white dark:bg-slate-800 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100 dark:focus-within:ring-blue-900/40">
                  <input id={id} type="text" inputMode="decimal" autoComplete="off" enterKeyHint="done" placeholder="0"
                    value={t.litros} onChange={e => mudar(t.codigo, e.target)} onFocus={e => e.target.select()} aria-describedby={acima ? `${id}-cap` : undefined}
                    className="h-full w-full min-w-0 bg-transparent pl-3 pr-1 text-right text-base font-semibold tabular-nums text-gray-900 dark:text-gray-100 placeholder:font-normal placeholder:text-gray-400 focus:outline-none disabled:text-gray-500" />
                  <span className="pr-3 text-sm text-gray-600 dark:text-gray-400" aria-hidden="true">L</span>
                </div>
              </div>
              {acima && <p id={`${id}-cap`} className="mt-1 text-[12.5px] text-amber-800 dark:text-amber-300">Passa da capacidade deste tanque. Confira os litros.</p>}
            </li>
          );
        })}
      </ul>

      <div className={`rounded-lg px-3 py-2 text-sm ${comparacao && comparacao.situacao !== 'confere'
        ? 'bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200' : 'bg-blue-50 dark:bg-blue-500/10 text-blue-900 dark:text-blue-100'}`} aria-live="polite">
        <p className="flex items-center justify-between gap-2">
          <span>Total recebido</span>
          <strong className="whitespace-nowrap tabular-nums">{fmtLitros(total)}</strong>
        </p>
        {litrosNota != null && (
          <p className="flex items-center justify-between gap-2 text-[13px]">
            <span>Na nota: <span className="tabular-nums">{fmtLitros(litrosNota)}</span></span>
            {comparacao && (
              <span className="text-right font-medium tabular-nums">
                {comparacao.situacao === 'confere' ? 'Confere'
                  : comparacao.situacao === 'falta' ? `Faltam ${fmtLitros(comparacao.dif)}` : `${fmtLitros(comparacao.dif)} a mais`}
              </span>
            )}
          </p>
        )}
      </div>
      {valorNota != null && (
        <div className="flex items-center justify-between gap-2 px-3 text-sm text-gray-600 dark:text-gray-300" aria-live="polite">
          <span>Valor por litro <span className="text-xs text-gray-500 dark:text-gray-400">({reais(Number(valorNota))} na nota)</span></span>
          <strong className="whitespace-nowrap tabular-nums text-gray-900 dark:text-gray-100">{unitario != null ? reais(unitario) : '—'}</strong>
        </div>
      )}
    </fieldset>
  );
}

// combustiveis: utils/nfTanques.combustiveisDaUnidade.
export function EscolhaCombustivel({ combustiveis, titulo, onEscolher }) {
  if (!combustiveis.length) return null;
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">{titulo}</p>
      <ul className="overflow-hidden rounded-xl border border-gray-200 dark:border-white/10 divide-y divide-gray-100 dark:divide-white/10">
        {combustiveis.map(({ produto, tanques }) => (
          <li key={produto.id}>
            <button type="button" onClick={() => onEscolher(produto)}
              className="flex min-h-12 w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-blue-50/60 dark:hover:bg-blue-500/10">
              <Fuel className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-sm font-medium text-gray-900 dark:text-gray-100">{produto.nome}</span>
              <span className="shrink-0 text-[12.5px] text-gray-600 dark:text-gray-400">{tanques.length} {tanques.length === 1 ? 'tanque' : 'tanques'}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
