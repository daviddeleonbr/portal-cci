// Menus do topo da fila da CCI: escolha das redes (com "Minhas redes") e exportação.

import { useEffect, useRef, useState } from 'react';
import { Building2, ChevronDown, FileDown, Star } from 'lucide-react';

export const BTN_TOPO = 'inline-flex items-center gap-2 h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 text-[13px] font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.06] transition-colors disabled:opacity-50';

function Menu({ rotulo, icone, titulo, disabled, largura = 'w-44', children }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (e) => { if (!ref.current?.contains(e.target)) setAberto(false); };
    const esc = (e) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);
  return (
    <div ref={ref} className="relative">
      <button type="button" className={BTN_TOPO} disabled={disabled} title={titulo} aria-expanded={aberto} onClick={() => setAberto(a => !a)}>
        {icone}<span className="truncate max-w-[12rem]">{rotulo}</span><ChevronDown className="h-3.5 w-3.5 text-gray-400" />
      </button>
      {aberto && (
        <div className={`absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-20 ${largura} max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 shadow-lg p-1.5`}>
          {children(() => setAberto(false))}
        </div>
      )}
    </div>
  );
}

const ITEM = 'flex-1 min-w-0 truncate text-left rounded-lg px-2.5 py-2 text-[13px] hover:bg-gray-100 dark:hover:bg-white/[0.06]';
const itemCls = (sel) => `${ITEM} ${sel ? 'font-semibold text-blue-700 dark:text-blue-300' : 'text-gray-700 dark:text-gray-200'}`;

// escopo: '' (todas) | 'minhas' | 'wp:<id>' | 'as:<id>'
export function MenuRedes({ redes, escopo, onEscopo, minhas, onMinhas }) {
  const rotulo = escopo === 'minhas' ? 'Minhas redes' : redes.find(r => r.chave === escopo)?.nome || 'Todas as redes';
  return (
    <Menu rotulo={rotulo} icone={<Building2 className="h-4 w-4 text-gray-400" />} largura="w-80">
      {(fechar) => {
        const escolher = (e) => { onEscopo(e); fechar(); };
        return (
          <>
            <div className="flex flex-col">
              <button type="button" className={itemCls(escopo === '')} onClick={() => escolher('')}>Todas as redes</button>
              <button type="button" className={`${itemCls(escopo === 'minhas')} disabled:opacity-50`} disabled={!minhas.length} onClick={() => escolher('minhas')}>
                Minhas redes{minhas.length ? ` (${minhas.length})` : ''}
              </button>
            </div>
            <p className="px-2.5 pt-2 pb-1.5 mt-1 border-t border-gray-100 dark:border-white/10 text-[11.5px] text-gray-500 dark:text-gray-400">
              Toque na estrela para marcar as redes sob sua responsabilidade. Fica salvo neste navegador.
            </p>
            <ul className="max-h-72 overflow-y-auto">
              {redes.map(r => {
                const minha = minhas.includes(r.chave);
                return (
                  <li key={r.chave} className="flex items-center">
                    <button type="button" aria-pressed={minha} aria-label={`${minha ? 'Tirar' : 'Pôr'} ${r.nome} ${minha ? 'de' : 'em'} Minhas redes`}
                      onClick={() => onMinhas(minha ? minhas.filter(c => c !== r.chave) : [...minhas, r.chave])}
                      className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-white/[0.06]">
                      <Star className={`h-4 w-4 ${minha ? 'fill-amber-400 text-amber-500' : 'text-gray-300 dark:text-gray-500'}`} />
                    </button>
                    <button type="button" className={itemCls(escopo === r.chave)} onClick={() => escolher(r.chave)}>{r.nome}</button>
                  </li>
                );
              })}
            </ul>
          </>
        );
      }}
    </Menu>
  );
}

export function MenuExportar({ disabled, onCsv, onPdf }) {
  return (
    <Menu rotulo="Exportar" icone={<FileDown className="h-4 w-4 text-gray-400" />} disabled={disabled} titulo="Exporta as notas da lista atual">
      {(fechar) => (
        <div className="flex flex-col">
          <button type="button" className={itemCls(false)} onClick={() => { fechar(); onCsv(); }}>Excel (CSV)</button>
          <button type="button" className={itemCls(false)} onClick={() => { fechar(); onPdf(); }}>PDF</button>
        </div>
      )}
    </Menu>
  );
}
