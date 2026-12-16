// Campo de texto de várias linhas com botão "Lista" (utils/listaTexto): marca a linha ou
// a seleção com "•", e o Enter já começa o próximo item. Cresce com o texto. O valor é
// texto puro: quem mostra precisa de `whitespace-pre-wrap`, senão as linhas se juntam.
import { useLayoutEffect, useRef } from 'react';
import { List } from 'lucide-react';
import { alternarLista, continuarLista } from '../../utils/listaTexto';

export default function CampoTextoLista({ id, rotulo, valor, onChange, placeholder, dica, classeRotulo = '', classeCampo = '' }) {
  const ref = useRef(null);
  const selecao = useRef(null); // cursor a devolver depois que o React troca o texto
  useLayoutEffect(() => {
    if (!selecao.current) return;
    const { ini, fim } = selecao.current;
    selecao.current = null;
    ref.current?.focus();
    ref.current?.setSelectionRange(ini, fim);
  });

  const aplicar = (r) => { selecao.current = r; onChange(r.texto); };
  const digitar = (e) => {
    const r = continuarLista(valor, e.target.value, e.target.selectionStart);
    if (r) aplicar(r); else onChange(e.target.value);
  };
  const lista = () => aplicar(alternarLista(valor, ref.current.selectionStart, ref.current.selectionEnd));

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className={classeRotulo}>{rotulo}</label>
        {/* mouseDown não tira o foco do campo (mantém a seleção e o teclado do celular aberto) */}
        <button type="button" onMouseDown={e => e.preventDefault()} onClick={lista} title="Marca a linha ou o trecho selecionado como lista"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 text-[13px] font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 active:bg-gray-100">
          <List className="h-4 w-4" aria-hidden="true" /> Lista
        </button>
      </div>
      <textarea id={id} ref={ref} value={valor} onChange={digitar} rows={3} placeholder={placeholder}
        aria-describedby={dica ? `${id}-dica` : undefined}
        className={`${classeCampo} field-sizing-content min-h-24 max-h-72`} />
      {dica && <p id={`${id}-dica`} className="mt-1 text-xs text-gray-600 dark:text-gray-400">{dica}</p>}
    </div>
  );
}
