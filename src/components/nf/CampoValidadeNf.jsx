// Validade do item da NF (opcional), no padrão DD/MM/AA. Só números: as barras
// entram sozinhas (o teclado numérico do celular não tem "/").

import { validadeOk, mascaraValidade } from '../../utils/nfManifestacao';

export default function CampoValidadeNf({ valor, onChange, idBase, disabled = false }) {
  const erro = !validadeOk(valor);
  const completa = valor.length === 8;
  return (
    <div>
      <label htmlFor={`${idBase}-validade`} className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
        Validade <span className="font-normal normal-case tracking-normal">(opcional)</span>
      </label>
      <input id={`${idBase}-validade`} type="text" inputMode="numeric" autoComplete="off" enterKeyHint="done"
        value={valor} disabled={disabled} placeholder="DD/MM/AA"
        aria-invalid={erro && completa} aria-describedby={erro ? `${idBase}-validade-ajuda` : undefined}
        onChange={(e) => onChange(mascaraValidade(e.target.value))}
        className={`h-11 w-full rounded-lg border bg-white px-3 text-base tabular-nums text-gray-900 placeholder:text-gray-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-gray-50 disabled:text-gray-500 dark:bg-slate-800 dark:text-gray-100 dark:focus:ring-blue-900/40 dark:disabled:bg-slate-800/40 sm:text-sm ${erro && completa ? 'border-rose-400 dark:border-rose-500/50' : 'border-gray-200 dark:border-white/10'}`} />
      {erro && (
        <p id={`${idBase}-validade-ajuda`} className={`mt-1 text-[11px] ${completa ? 'text-rose-600 dark:text-rose-400' : 'text-gray-500 dark:text-gray-400'}`}>
          {completa ? 'Data inválida. Confira o dia e o mês.' : 'Complete com dia, mês e ano, ou apague.'}
        </p>
      )}
    </div>
  );
}
