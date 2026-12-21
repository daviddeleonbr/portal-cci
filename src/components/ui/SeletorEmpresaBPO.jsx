import { useState, useEffect, useRef, useMemo } from 'react';
import { motion as Motion, AnimatePresence } from 'framer-motion';
import { Building2, ChevronDown, Search, Check, Layers } from 'lucide-react';

// Seletor de empresa da rede (telas BPO admin), no mesmo visual do SeletorRedeBPO:
// lista com CNPJ e código, "Todas as empresas da rede" no topo, busca quando há
// muitas empresas e teclado (↑/↓, Enter, Esc).
//
// Props:
//   empresas: linhas de `clientes` (id, nome, cnpj?, empresa_codigo?)
//   value: '' (nenhuma) | 'todas' | id da empresa
//   onChange: (valor) => void
//   permitirTodas?: mostra "Todas as empresas da rede" (padrão: com 2+ empresas)
//   disabled?, placeholder?, destaque? (borda azul pedindo a escolha)
const fmtCnpj = (v) => {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : '';
};
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const MIN_BUSCA = 7; // a partir de quantas empresas aparece a busca

export default function SeletorEmpresaBPO({
  empresas = [],
  value = '',
  onChange,
  permitirTodas,
  disabled = false,
  placeholder = 'Escolha a empresa',
  destaque = false,
}) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const [ativo, setAtivo] = useState(0);
  const ref = useRef(null);
  const buscaRef = useRef(null);
  const listaRef = useRef(null);
  const comTodas = permitirTodas ?? empresas.length > 1;
  const comBusca = empresas.length >= MIN_BUSCA;

  useEffect(() => {
    const onClick = (e) => { if (ref.current && !ref.current.contains(e.target)) setAberto(false); };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const opcoes = useMemo(() => {
    const q = semAcento(busca.trim());
    const dig = busca.replace(/\D/g, '');
    const lista = empresas
      .filter(e => !q || semAcento(e.nome).includes(q) || (dig && String(e.cnpj || '').replace(/\D/g, '').includes(dig))
        || (e.empresa_codigo != null && String(e.empresa_codigo) === busca.trim()))
      .map(e => ({ valor: e.id, nome: e.nome, cnpj: fmtCnpj(e.cnpj), codigo: e.empresa_codigo }));
    return comTodas && !q ? [{ valor: 'todas', nome: 'Todas as empresas da rede', todas: true }, ...lista] : lista;
  }, [empresas, busca, comTodas]);

  // Ao abrir: posiciona na opção escolhida e foca a busca (ou a lista)
  useEffect(() => {
    if (!aberto) return;
    const i = opcoes.findIndex(o => o.valor === value);
    setAtivo(i >= 0 ? i : 0);
    setTimeout(() => (comBusca ? buscaRef.current : listaRef.current)?.focus(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);
  useEffect(() => { if (busca) setAtivo(0); }, [busca]);
  useEffect(() => {
    if (!aberto) return;
    listaRef.current?.querySelector(`[data-i="${ativo}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [ativo, aberto]);

  const atual = value === 'todas' ? { nome: 'Todas as empresas da rede', todas: true }
    : empresas.find(e => e.id === value) || null;

  const escolher = (op) => { onChange(op.valor); setAberto(false); setBusca(''); };
  const teclado = (e) => {
    if (!aberto) {
      if (['ArrowDown', 'Enter', ' '].includes(e.key) && !disabled) { e.preventDefault(); setAberto(true); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setAtivo(i => Math.min(i + 1, opcoes.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAtivo(i => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (opcoes[ativo]) escolher(opcoes[ativo]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAberto(false); }
    else if (e.key === 'Tab') setAberto(false);
  };

  return (
    <div ref={ref} className="relative" onKeyDown={teclado}>
      <button type="button" disabled={disabled} onClick={() => setAberto(o => !o)}
        aria-haspopup="listbox" aria-expanded={aberto}
        className={`w-full h-10 inline-flex items-center justify-between gap-2 rounded-lg border px-3 text-sm transition-colors ${
          aberto || destaque
            ? 'border-blue-400 ring-2 ring-blue-100 text-gray-800 bg-white'
            : 'border-gray-200 bg-white text-gray-700 hover:border-blue-300'
        } disabled:cursor-not-allowed disabled:bg-gray-50 disabled:opacity-70`}>
        {atual?.todas ? <Layers className="h-4 w-4 flex-shrink-0 text-gray-400" aria-hidden="true" /> : <Building2 className="h-4 w-4 flex-shrink-0 text-gray-400" aria-hidden="true" />}
        {atual ? (
          <span className="flex-1 truncate text-left">
            {atual.nome}
            {atual.todas && <span className="text-gray-400"> · {empresas.length}</span>}
          </span>
        ) : (
          <span className="flex-1 truncate text-left text-gray-400">{placeholder}</span>
        )}
        <ChevronDown className={`h-3.5 w-3.5 flex-shrink-0 text-gray-400 transition-transform ${aberto ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      <AnimatePresence>
        {aberto && (
          <Motion.div
            initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.12 }}
            className="absolute left-0 right-0 top-full z-40 mt-1 min-w-[300px] overflow-hidden rounded-xl border border-gray-200/70 bg-white shadow-xl">
            {comBusca && (
              <div className="border-b border-gray-100 p-2">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" aria-hidden="true" />
                  <input ref={buscaRef} type="text" value={busca} onChange={(e) => setBusca(e.target.value)}
                    placeholder="Buscar por nome, CNPJ ou código…" aria-label="Buscar empresa"
                    className="h-8 w-full rounded-md border border-gray-200 pl-8 pr-2 text-[12px] focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                </div>
              </div>
            )}
            <div ref={listaRef} role="listbox" tabIndex={-1} aria-label="Empresas" className="max-h-80 overflow-y-auto py-1 focus:outline-none">
              {opcoes.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-gray-400">Nenhuma empresa {busca ? `para "${busca}"` : 'nesta rede'}.</p>
              ) : opcoes.map((op, i) => {
                const selecionada = op.valor === value;
                return (
                  <button key={op.valor} type="button" role="option" aria-selected={selecionada} data-i={i}
                    onClick={() => escolher(op)} onMouseEnter={() => setAtivo(i)}
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors ${
                      i === ativo ? 'bg-gray-50' : ''} ${selecionada ? 'bg-blue-50/60' : ''} ${op.todas ? 'border-b border-gray-100' : ''}`}>
                    <span className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg ${op.todas ? 'bg-teal-50 text-teal-700' : 'bg-gray-100 text-gray-500'}`}>
                      {op.todas ? <Layers className="h-3.5 w-3.5" aria-hidden="true" /> : <Building2 className="h-3.5 w-3.5" aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[13px] ${selecionada ? 'font-semibold text-blue-900' : 'text-gray-800'}`}>{op.nome}</span>
                      <span className="block truncate text-[10.5px] text-gray-400">
                        {op.todas
                          ? `${empresas.length} empresas · visão consolidada (demora mais)`
                          : [op.cnpj, op.codigo != null && op.codigo !== '' ? `cód. ${op.codigo}` : null].filter(Boolean).join(' · ') || ' '}
                      </span>
                    </span>
                    {selecionada && <Check className="h-4 w-4 flex-shrink-0 text-blue-600" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </Motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
