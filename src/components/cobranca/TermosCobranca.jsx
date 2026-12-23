// Termos de cobrança do BPO da empresa e contas bancárias cobradas (migration 272).
// São os dados do Anexo I e do Anexo III do contrato: início dos serviços, período de
// apuração, parcela fixa, preços unitários e as contas conciliadas.

import { useEffect, useState } from 'react';
import { Loader2, Plus, Trash2, Save, Pencil, X } from 'lucide-react';
import InputData from '../ui/InputData';
import * as cobrancaService from '../../services/cobrancaBpoService';
import { TIPOS_CONTA, rotuloTipoConta, dataBR } from '../../utils/cobrancaBpo';
import { formatCurrency } from '../../utils/format';

const inp = 'h-9 w-full min-w-0 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-sm focus:border-blue-400 focus:outline-none';
const rot = 'mb-1 block text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400';
const cartao = 'rounded-xl border border-gray-200/60 dark:border-white/10 bg-white dark:bg-slate-900 p-4 shadow-sm';
const btn = 'inline-flex items-center gap-1.5 h-9 rounded-lg border border-gray-200 dark:border-white/10 px-3 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04] disabled:opacity-50';
const btnPrim = 'inline-flex items-center gap-1.5 h-9 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50';

const TERMO_VAZIO = { ativo: true, data_inicio: '', data_fim: '', dia_fim_periodo: 20, parcela_fixa: [{ descricao: 'Conciliação de caixas', valor: '' }], preco_conta: '', preco_conta_automatica: '', preco_nota: '', preco_titulo: '', observacoes: '' };
const CONTA_VAZIA = { banco: '', agencia: '', conta: '', tipo: 'corrente', data_inicio: '', data_fim: '' };

export default function TermosCobranca({ clienteId, termo, contas, onMudou, onToast }) {
  const [f, setF] = useState(TERMO_VAZIO);
  const [salvando, setSalvando] = useState(false);
  const [conta, setConta] = useState(null);       // null = fechado; objeto = formulário
  const [salvandoConta, setSalvandoConta] = useState(false);

  useEffect(() => {
    setF(termo ? {
      ...termo, data_fim: termo.data_fim || '', observacoes: termo.observacoes || '',
      parcela_fixa: (termo.parcela_fixa?.length ? termo.parcela_fixa : TERMO_VAZIO.parcela_fixa).map(i => ({ ...i })),
    } : TERMO_VAZIO);
    setConta(null);
  }, [termo, clienteId]);

  const set = (campo, v) => setF(a => ({ ...a, [campo]: v }));
  const setItem = (i, campo, v) => setF(a => ({ ...a, parcela_fixa: a.parcela_fixa.map((x, k) => (k === i ? { ...x, [campo]: v } : x)) }));

  const salvar = async () => {
    setSalvando(true);
    try {
      await cobrancaService.salvarTermo(clienteId, f);
      onToast?.({ tipo: 'success', mensagem: 'Termos de cobrança salvos.' });
      await onMudou?.();
    } catch (e) { onToast?.({ tipo: 'error', mensagem: e.message }); }
    finally { setSalvando(false); }
  };

  const salvarConta = async () => {
    setSalvandoConta(true);
    try {
      await cobrancaService.salvarConta(clienteId, conta);
      setConta(null);
      await onMudou?.();
    } catch (e) { onToast?.({ tipo: 'error', mensagem: e.message }); }
    finally { setSalvandoConta(false); }
  };

  const removerConta = async (c) => {
    if (!confirm(`Remover a conta ${c.banco} ${c.conta || ''}? Para parar de cobrar a partir de uma data, use "Editar" e informe o encerramento.`)) return;
    try { await cobrancaService.excluirConta(c.id); await onMudou?.(); }
    catch (e) { onToast?.({ tipo: 'error', mensagem: e.message }); }
  };

  const totalFixa = f.parcela_fixa.reduce((s, i) => s + (Number(String(i.valor).replace(',', '.')) || 0), 0);

  return (
    <div className="space-y-4">
      <div className={cartao}>
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-3">Termos de cobrança (Anexo III do contrato)</p>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div>
            <label className={rot}>Início dos serviços</label>
            <InputData value={f.data_inicio} onChange={e => set('data_inicio', e.target.value)} titulo="Início dos serviços" className={inp} />
          </div>
          <div>
            <label className={rot}>Término (se houver)</label>
            <InputData value={f.data_fim} onChange={e => set('data_fim', e.target.value)} titulo="Término dos serviços" className={inp} />
          </div>
          <div>
            <label className={rot} htmlFor="cob-dia">Período das notas termina no dia</label>
            <input id="cob-dia" type="number" min={1} max={28} value={f.dia_fim_periodo} onChange={e => set('dia_fim_periodo', e.target.value)} className={inp}
              title="Dia em que fecha o período de apuração das notas e dos títulos (ex.: 20 = de 21 a 20). As contas bancárias são cobradas pelo mês cheio." />
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm text-gray-700 dark:text-gray-200 cursor-pointer select-none">
            <input type="checkbox" checked={f.ativo !== false} onChange={e => set('ativo', e.target.checked)} className="h-4 w-4 rounded border-gray-300 text-blue-600" />
            Cobrança ativa
          </label>
        </div>

        <p className={`${rot} mt-4`}>Parcela fixa mensal</p>
        <div className="space-y-2">
          {f.parcela_fixa.map((i, k) => (
            <div key={k} className="flex items-center gap-2">
              <input value={i.descricao} onChange={e => setItem(k, 'descricao', e.target.value)} placeholder="Serviço (ex.: Conciliação de caixas)" className={inp} aria-label="Serviço da parcela fixa" />
              <input value={i.valor} onChange={e => setItem(k, 'valor', e.target.value)} placeholder="Valor" inputMode="decimal" className={`${inp} max-w-[130px] text-right`} aria-label="Valor mensal" />
              <button type="button" onClick={() => setF(a => ({ ...a, parcela_fixa: a.parcela_fixa.filter((_, x) => x !== k) }))}
                className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10" aria-label="Remover item"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setF(a => ({ ...a, parcela_fixa: [...a.parcela_fixa, { descricao: '', valor: '' }] }))} className={btn}><Plus className="h-4 w-4" /> Item</button>
            <span className="text-sm text-gray-600 dark:text-gray-300">Parcela fixa: <strong>{formatCurrency(totalFixa)}</strong></span>
          </div>
        </div>

        <p className={`${rot} mt-4`}>Parcela variável (preço unitário)</p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div>
            <label className={rot} htmlFor="cob-conta">Por conta corrente ou de aplicação</label>
            <input id="cob-conta" value={f.preco_conta} onChange={e => set('preco_conta', e.target.value)} inputMode="decimal" placeholder="160,00" className={`${inp} text-right`} />
          </div>
          <div>
            <label className={rot} htmlFor="cob-auto">Por aplicação automática</label>
            <input id="cob-auto" value={f.preco_conta_automatica} onChange={e => set('preco_conta_automatica', e.target.value)} inputMode="decimal" placeholder="80,00" className={`${inp} text-right`} />
          </div>
          <div>
            <label className={rot} htmlFor="cob-nota">Por nota lançada</label>
            <input id="cob-nota" value={f.preco_nota} onChange={e => set('preco_nota', e.target.value)} inputMode="decimal" placeholder="5,00" className={`${inp} text-right`} />
          </div>
          <div>
            <label className={rot} htmlFor="cob-titulo">Por título sem nota (marcado)</label>
            <input id="cob-titulo" value={f.preco_titulo ?? ''} onChange={e => set('preco_titulo', e.target.value)} inputMode="decimal" placeholder="2,50" className={`${inp} text-right`}
              title="Título a pagar lançado pela CCI sem nota de entrada, que a CCI marcou para cobrar no demonstrativo" />
          </div>
        </div>

        <label className={`${rot} mt-4`} htmlFor="cob-obs">Observações internas</label>
        <textarea id="cob-obs" value={f.observacoes} onChange={e => set('observacoes', e.target.value)} rows={2} className={`${inp} h-auto py-2`} />

        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-[11.5px] text-gray-500 dark:text-gray-400">
            {termo?.atualizado_em ? `Alterado por ${termo.atualizado_por_nome || '—'} em ${new Date(termo.atualizado_em).toLocaleString('pt-BR')}` : 'Ainda não salvo para esta empresa.'}
          </span>
          <button type="button" onClick={salvar} disabled={salvando} className={btnPrim}>
            {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Salvar termos
          </button>
        </div>
      </div>

      <div className={cartao}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Contas bancárias cobradas (Anexo I do contrato)</p>
          {!conta && <button type="button" onClick={() => setConta({ ...CONTA_VAZIA, data_inicio: termo?.data_inicio || '' })} className={btn}><Plus className="h-4 w-4" /> Conta</button>}
        </div>
        {conta && (
          <div className="mb-3 rounded-lg border border-blue-200 dark:border-blue-500/30 bg-blue-50/40 dark:bg-blue-500/[0.06] p-3">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
              <input value={conta.banco} onChange={e => setConta({ ...conta, banco: e.target.value })} placeholder="Banco" className={`${inp} col-span-2`} aria-label="Banco" />
              <input value={conta.agencia || ''} onChange={e => setConta({ ...conta, agencia: e.target.value })} placeholder="Agência" className={inp} aria-label="Agência" />
              <input value={conta.conta || ''} onChange={e => setConta({ ...conta, conta: e.target.value })} placeholder="Conta" className={inp} aria-label="Conta" />
              <select value={conta.tipo} onChange={e => setConta({ ...conta, tipo: e.target.value })} className={`${inp} col-span-2`} aria-label="Tipo da conta">
                {Object.entries(TIPOS_CONTA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <div className="col-span-1 md:col-span-2">
                <label className={rot}>Conciliada desde</label>
                <InputData value={conta.data_inicio} onChange={e => setConta({ ...conta, data_inicio: e.target.value })} titulo="Conciliada desde" className={inp} />
              </div>
              <div className="col-span-1 md:col-span-2">
                <label className={rot}>Encerrada em (se houver)</label>
                <InputData value={conta.data_fim || ''} onChange={e => setConta({ ...conta, data_fim: e.target.value })} titulo="Encerrada em" className={inp} />
              </div>
              <div className="col-span-2 flex items-end justify-end gap-2">
                <button type="button" onClick={() => setConta(null)} className={btn}><X className="h-4 w-4" /> Cancelar</button>
                <button type="button" onClick={salvarConta} disabled={salvandoConta} className={btnPrim}>
                  {salvandoConta ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Salvar conta
                </button>
              </div>
            </div>
          </div>
        )}
        {contas.length === 0 ? (
          <p className="text-sm italic text-gray-500 dark:text-gray-400">Nenhuma conta cadastrada. Sem contas, o demonstrativo não cobra conciliação bancária.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                <tr><th className="py-1.5 pr-3">Banco</th><th className="pr-3">Agência</th><th className="pr-3">Conta</th><th className="pr-3">Tipo</th><th className="pr-3">Desde</th><th className="pr-3">Encerrada</th><th /></tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/10 text-gray-800 dark:text-gray-200">
                {contas.map(c => (
                  <tr key={c.id}>
                    <td className="py-2 pr-3">{c.banco}</td><td className="pr-3">{c.agencia || '—'}</td><td className="pr-3">{c.conta || '—'}</td>
                    <td className="pr-3">{rotuloTipoConta(c.tipo)}</td><td className="pr-3">{dataBR(c.data_inicio)}</td><td className="pr-3">{dataBR(c.data_fim) || '—'}</td>
                    <td className="whitespace-nowrap text-right">
                      <button type="button" onClick={() => setConta({ ...c })} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-white/[0.06]" aria-label="Editar conta"><Pencil className="h-4 w-4" /></button>
                      <button type="button" onClick={() => removerConta(c)} className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10" aria-label="Remover conta"><Trash2 className="h-4 w-4" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
