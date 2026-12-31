// Validade do item da NF. Só números: as barras entram sozinhas (o teclado
// numérico do celular não tem "/"). valor = { texto, sem }; "sem" é o "Produto
// sem validade", usado onde a validade é obrigatória (ao adicionar item).

import { validadeParaData, dataParaValidade, mascaraValidade } from '../../utils/nfManifestacao';

export default function CampoValidadeNf({ valor, onChange, idBase, obrigatorio = false, disabled = false }) {
  const iso = validadeParaData(valor.texto);
  const completo = valor.texto.replace(/\D/g, '').length >= 4;
  const erro = completo && iso === null;
  return (
    <div>
      <label htmlFor={`${idBase}-validade`} className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
        Validade {obrigatorio ? <span className="text-rose-500">*</span> : <span className="font-normal normal-case tracking-normal text-gray-500">(opcional)</span>}
      </label>
      <div className="flex gap-2">
        <input id={`${idBase}-validade`} type="text" inputMode="numeric" autoComplete="off" enterKeyHint="done" maxLength={10}
          value={valor.sem ? '' : valor.texto} disabled={disabled || valor.sem} placeholder="MM/AA ou DD/MM/AA"
          aria-invalid={erro} aria-describedby={`${idBase}-validade-ajuda`}
          onChange={(e) => onChange({ texto: mascaraValidade(e.target.value), sem: false })}
          className={`h-11 w-full min-w-0 flex-1 rounded-lg border bg-white px-3 text-base tabular-nums text-gray-900 placeholder:text-sm placeholder:text-gray-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-gray-50 dark:bg-slate-800 dark:text-gray-100 dark:focus:ring-blue-900/40 dark:disabled:bg-slate-800/40 sm:text-sm ${erro ? 'border-rose-400 dark:border-rose-500/50' : 'border-gray-200 dark:border-white/10'}`} />
        {obrigatorio && (
          <button type="button" aria-pressed={valor.sem} disabled={disabled} onClick={() => onChange({ texto: '', sem: !valor.sem })}
            className={`h-11 shrink-0 rounded-lg border px-3 text-[13px] font-medium ${valor.sem ? 'border-blue-600 bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300' : 'border-gray-200 text-gray-700 dark:border-white/10 dark:text-gray-300'}`}>
            Sem validade
          </button>
        )}
      </div>
      <p id={`${idBase}-validade-ajuda`} className={`mt-1 text-[11px] ${erro ? 'text-rose-600 dark:text-rose-400' : 'text-gray-500 dark:text-gray-400'}`}>
        {valor.sem ? 'Este produto não tem data de validade.'
          : erro ? 'Data inválida. Confira o dia e o mês.'
          : iso ? `Vence em ${dataParaValidade(iso)}`
          : 'Digite só os números, como está na embalagem.'}
      </p>
    </div>
  );
}
