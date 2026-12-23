// Usuários da CCI no sistema de gestão da rede (migration 274, DECISIONS D39).
// A cobrança do BPO só conta as notas lançadas por estes usuários. A lista mostra quem
// já lançou notas da rede (para marcar com um clique) e permite incluir um nome à mão.

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, UserCheck, UserMinus } from 'lucide-react';
import * as cobrancaService from '../../services/cobrancaBpoService';
import { dataBR } from '../../utils/cobrancaBpo';

const inp = 'h-9 w-full min-w-0 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-sm focus:border-blue-400 focus:outline-none';
const cartao = 'rounded-xl border border-gray-200/60 dark:border-white/10 bg-white dark:bg-slate-900 p-4 shadow-sm';
const btn = 'inline-flex items-center gap-1.5 h-8 rounded-lg border border-gray-200 dark:border-white/10 px-2.5 text-[12.5px] text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04] disabled:opacity-50';

export default function UsuariosCciRede({ rede, onMudou, onToast }) {
  const [lista, setLista] = useState(null);     // null = carregando
  const [novo, setNovo] = useState('');
  const [ocupado, setOcupado] = useState('');   // nome/id em gravação

  const carregar = useCallback(async () => {
    if (!rede?.id) { setLista([]); return; }
    try { setLista(await cobrancaService.listarUsuariosErp(rede)); }
    catch (e) { onToast?.({ tipo: 'error', mensagem: e.message }); setLista([]); }
  }, [rede, onToast]);
  useEffect(() => { setLista(null); carregar(); }, [carregar]);

  const alternar = async (u) => {
    setOcupado(u.usuario);
    try {
      if (u.cadastro_id) await cobrancaService.desmarcarUsuarioCci(u.cadastro_id);
      else await cobrancaService.marcarUsuarioCci(rede, u.usuario);
      await carregar();
      await onMudou?.();
    } catch (e) { onToast?.({ tipo: 'error', mensagem: e.message }); }
    finally { setOcupado(''); }
  };

  const incluir = async () => {
    if (!novo.trim()) return;
    setOcupado('+');
    try {
      await cobrancaService.marcarUsuarioCci(rede, novo);
      setNovo('');
      await carregar();
      await onMudou?.();
    } catch (e) { onToast?.({ tipo: 'error', mensagem: e.message }); }
    finally { setOcupado(''); }
  };

  const daCci = (lista || []).filter(u => u.cadastro_id).length;

  return (
    <div className={cartao}>
      <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Usuários da CCI no sistema de gestão{lista ? ` · ${daCci} marcado(s)` : ''}</p>
      <p className="mt-0.5 mb-3 text-[12px] text-gray-600 dark:text-gray-400">
        Vale para todas as empresas desta rede. Só as notas lançadas por estes usuários entram na cobrança; as lançadas pela equipe do cliente ficam de fora.
      </p>

      {lista === null ? (
        <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-blue-600" /></div>
      ) : lista.length === 0 ? (
        <p className="text-sm italic text-gray-500 dark:text-gray-400">
          Ainda não há usuários identificados nas notas desta rede. No demonstrativo, use &quot;Identificar quem lançou&quot;, ou inclua o nome abaixo.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
              <tr><th className="py-1.5 pr-3">Usuário no sistema de gestão</th><th className="pr-3 text-right">Notas lançadas</th><th className="pr-3 pl-4">Última</th><th /></tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-white/10 text-gray-800 dark:text-gray-200">
              {lista.map(u => (
                <tr key={u.cadastro_id || u.usuario}>
                  <td className="py-2 pr-3">
                    {u.usuario}
                    {u.cadastro_id && <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"><UserCheck className="h-3 w-3" aria-hidden="true" /> CCI</span>}
                  </td>
                  <td className="pr-3 text-right font-mono tabular-nums">{u.notas}</td>
                  <td className="pr-3 pl-4">{dataBR(u.ultima) || '—'}</td>
                  <td className="whitespace-nowrap text-right">
                    <button type="button" onClick={() => alternar(u)} disabled={!!ocupado} className={btn}>
                      {ocupado === u.usuario ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : u.cadastro_id ? <UserMinus className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                      {u.cadastro_id ? 'Não é da CCI' : 'É da CCI'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-3 flex items-center gap-2">
        <input value={novo} onChange={e => setNovo(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') incluir(); }}
          placeholder="Nome do usuário como aparece no sistema de gestão" aria-label="Nome do usuário da CCI no sistema de gestão" className={`${inp} max-w-md`} />
        <button type="button" onClick={incluir} disabled={!!ocupado || !novo.trim()} className={`${btn} h-9`}>
          {ocupado === '+' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Incluir
        </button>
      </div>
    </div>
  );
}
