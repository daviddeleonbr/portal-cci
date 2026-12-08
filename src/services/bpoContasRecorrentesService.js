// BPO › Contas a pagar › Contas recorrentes (migration 256). Lembretes da CCI para
// lançar no sistema do cliente as contas que se repetem. Só admin (RLS).
// Regra das ocorrências: utils/contasRecorrentes.
import { supabase } from '../lib/supabase';

const COLS = 'id, cliente_id, descricao, fornecedor, valor_previsto, frequencia, dias_mes, dias_semana, dias_ano, antecedencia_dias, observacao, ativo, inicio, criado_por_nome, criado_em, atualizado_em';
const COLS_LANC = 'id, recorrente_id, vencimento, situacao, valor, observacao, marcado_por_nome, marcado_em';

const numOuNull = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);

export async function listar(clienteIds) {
  const ids = (clienteIds || []).filter(Boolean);
  if (!ids.length) return [];
  const { data, error } = await supabase
    .from('bpo_cp_recorrentes')
    .select(COLS)
    .in('cliente_id', ids)
    .order('descricao');
  if (error) throw error;
  return data || [];
}

// Todas as contas ATIVAS que o admin enxerga (RLS), com a empresa — p/ o lembrete global
// do cabeçalho (qualquer página do admin).
export async function listarAtivasComEmpresa() {
  const { data, error } = await supabase
    .from('bpo_cp_recorrentes')
    .select(`${COLS}, cliente:clientes(id, nome, chave_api_id, as_rede_id)`)
    .eq('ativo', true)
    .order('descricao');
  if (error) throw error;
  return data || [];
}

// Marcações das contas no período (vencimento entre de e ate).
export async function listarLancamentos(recorrenteIds, de, ate) {
  const ids = (recorrenteIds || []).filter(Boolean);
  if (!ids.length) return [];
  const { data, error } = await supabase
    .from('bpo_cp_recorrente_lancamentos')
    .select(COLS_LANC)
    .in('recorrente_id', ids)
    .gte('vencimento', de)
    .lte('vencimento', ate);
  if (error) throw error;
  return data || [];
}

// Cria (sem id) ou altera (com id). Só os dias da frequência escolhida são gravados.
export async function salvar(r, { usuarioNome = '' } = {}) {
  const payload = {
    cliente_id: r.cliente_id,
    descricao: String(r.descricao || '').trim().slice(0, 200),
    fornecedor: String(r.fornecedor || '').trim().slice(0, 200) || null,
    valor_previsto: numOuNull(r.valor_previsto),
    frequencia: r.frequencia,
    dias_mes: r.frequencia === 'dias_mes' ? [...new Set(r.dias_mes || [])].sort((a, b) => a - b) : [],
    dias_semana: r.frequencia === 'dias_semana' ? [...new Set(r.dias_semana || [])].sort((a, b) => a - b) : [],
    dias_ano: r.frequencia === 'dias_ano' ? [...new Set(r.dias_ano || [])].sort() : [],
    antecedencia_dias: Number(r.antecedencia_dias) || 0,
    observacao: String(r.observacao || '').trim().slice(0, 500) || null,
    ativo: r.ativo !== false,
    ...(r.inicio ? { inicio: r.inicio } : {}),
  };
  const q = r.id
    ? supabase.from('bpo_cp_recorrentes').update(payload).eq('id', r.id)
    : supabase.from('bpo_cp_recorrentes').insert({ ...payload, criado_por_nome: usuarioNome || null });
  const { data, error } = await q.select(COLS).single();
  if (error) throw error;
  return data;
}

// Exclui a conta e o histórico de marcações (cascade). Para só parar de lembrar, use ativo=false.
export async function excluir(id) {
  const { error } = await supabase.from('bpo_cp_recorrentes').delete().eq('id', id);
  if (error) throw error;
}

// Marca a ocorrência: 'lancado' | 'nao_havera' (upsert por conta + data).
export async function marcar({ recorrenteId, vencimento, situacao = 'lancado', valor = null, observacao = '' }, { usuarioNome = '' } = {}) {
  const { error } = await supabase
    .from('bpo_cp_recorrente_lancamentos')
    .upsert({
      recorrente_id: recorrenteId,
      vencimento,
      situacao,
      valor: numOuNull(valor),
      observacao: String(observacao || '').trim().slice(0, 500) || null,
      marcado_por_nome: usuarioNome || null,
      marcado_em: new Date().toISOString(),
    }, { onConflict: 'recorrente_id,vencimento' });
  if (error) throw error;
}

// Volta a ocorrência para pendente.
export async function desmarcar(recorrenteId, vencimento) {
  const { error } = await supabase
    .from('bpo_cp_recorrente_lancamentos')
    .delete()
    .eq('recorrente_id', recorrenteId)
    .eq('vencimento', vencimento);
  if (error) throw error;
}
