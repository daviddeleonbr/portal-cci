// Cabeçalho do admin: contas recorrentes a LANÇAR no sistema do cliente (BPO › Contas
// a pagar, migration 256). Fica visível em qualquer página enquanto houver ocorrência
// pendente cujo aviso já começou — só some quando alguém marca "Lançado no sistema"
// (ou "Não haverá"). Só para quem tem a permissão do Contas a pagar.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ChevronRight, Repeat } from 'lucide-react';
import { useAdminSession } from '../../hooks/useAuth';
import { useRecorrentesPendentes } from '../../hooks/useRecorrentesPendentes';
import { adminAtendeRegra } from './adminNavegacao';
import { formatCurrency } from '../../utils/format';

const dataBR = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '');

export default function LembreteRecorrentes() {
  const session = useAdminSession();
  const pode = !!session && adminAtendeRegra(session.usuario, { permissao: 'bpo_contas_pagar' });
  const { pendentes, disponivel } = useRecorrentesPendentes(pode);
  const [aberto, setAberto] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (e) => { if (ref.current && !ref.current.contains(e.target)) setAberto(false); };
    const esc = (e) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);

  // Agrupa por empresa (rede → empresa), atrasadas primeiro
  const grupos = useMemo(() => {
    const m = new Map();
    [...pendentes].sort((a, b) => Number(b.atrasada) - Number(a.atrasada) || a.data.localeCompare(b.data)).forEach(o => {
      const c = o.recorrente.cliente || {};
      const k = c.id || o.clienteId;
      if (!m.has(k)) m.set(k, { cliente: c, itens: [] });
      m.get(k).itens.push(o);
    });
    return [...m.values()];
  }, [pendentes]);

  if (!pode || !disponivel || !pendentes.length) return null;
  const atrasadas = pendentes.filter(o => o.atrasada).length;

  const abrir = (cliente) => {
    setAberto(false);
    const rede = cliente?.chave_api_id ? `webposto:${cliente.chave_api_id}` : cliente?.as_rede_id ? `autosystem:${cliente.as_rede_id}` : '';
    navigate(`/admin/bpo/contas-pagar?aba=recorrentes${rede ? `&rede=${encodeURIComponent(rede)}` : ''}`);
  };

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setAberto(a => !a)} aria-expanded={aberto} aria-haspopup="dialog"
        title={`${pendentes.length} conta(s) recorrente(s) para lançar no sistema${atrasadas ? ` · ${atrasadas} atrasada(s)` : ''}`}
        className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ring-1 transition-colors ${atrasadas
          ? 'bg-red-50 text-red-700 ring-red-200 hover:bg-red-100 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-500/30'
          : 'bg-violet-50 text-violet-800 ring-violet-200 hover:bg-violet-100 dark:bg-violet-500/15 dark:text-violet-200 dark:ring-violet-500/30'}`}>
        {atrasadas ? <AlertTriangle className="h-4 w-4" aria-hidden="true" /> : <Repeat className="h-4 w-4" aria-hidden="true" />}
        <span className="tabular-nums">{pendentes.length}</span>
        <span className="hidden md:inline">a lançar</span>
      </button>

      {aberto && (
        <div role="dialog" aria-label="Contas recorrentes para lançar"
          className="absolute right-0 top-full z-50 mt-2 w-[min(380px,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl dark:border-white/10 dark:bg-slate-900">
          <div className="border-b border-gray-100 px-4 py-3 dark:border-white/10">
            <p className="text-sm font-bold text-gray-900 dark:text-slate-100">Contas recorrentes para lançar</p>
            <p className="text-xs text-gray-600 dark:text-slate-400">Ficam aqui até alguém marcar “Lançado no sistema”.</p>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {grupos.map(g => (
              <div key={g.cliente.id || g.itens[0].clienteId} className="border-b border-gray-100 last:border-0 dark:border-white/5">
                <button type="button" onClick={() => abrir(g.cliente)}
                  className="flex w-full items-center justify-between gap-2 bg-gray-50 px-4 py-1.5 text-left text-[11px] font-bold uppercase tracking-wide text-gray-600 hover:bg-gray-100 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10">
                  <span className="truncate">{g.cliente.nome || 'Empresa'}</span>
                  <span className="inline-flex shrink-0 items-center gap-0.5 normal-case tracking-normal text-blue-700 dark:text-teal-300">Abrir <ChevronRight className="h-3 w-3" aria-hidden="true" /></span>
                </button>
                <ul>
                  {g.itens.map(o => (
                    <li key={o.chave} className="flex items-start gap-2 px-4 py-2">
                      <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${o.atrasada ? 'bg-red-500' : 'bg-violet-500'}`} aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-gray-900 dark:text-slate-100">{o.recorrente.descricao}</p>
                        <p className={`text-xs ${o.atrasada ? 'font-semibold text-red-600 dark:text-red-300' : 'text-gray-600 dark:text-slate-400'}`}>
                          {o.atrasada ? 'Venceu' : 'Vence'} {dataBR(o.data)}{o.recorrente.fornecedor ? ` · ${o.recorrente.fornecedor}` : ''}
                        </p>
                      </div>
                      {o.valor != null && <span className="shrink-0 text-xs font-semibold tabular-nums text-gray-800 dark:text-slate-200">{formatCurrency(o.valor)}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
