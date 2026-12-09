// Conciliação do Caixa Administrativo: entradas (sangrias etc.) ligadas às saídas
// (depósito/transferência p/ o banco) de uma conta caixa. Tabelas da migration 252;
// gravação atômica pela RPC cci_caixa_adm_conciliar. RLS: admin que vê a rede (252) ou
// cliente com a permissão 'caixa_administrativo', na própria rede e nas empresas liberadas
// (260). O cliente só desfaz as conciliações feitas por clientes (criado_por_tipo).
import { supabase } from '../lib/supabase';

const COLS_ITEM = 'id, conciliacao_id, empresa_codigo, conta_codigo, item_chave, lado, movimento_conta_codigo, sangria_codigo, data, valor, descricao';
const COLS_CAB = 'id, chave_api_id, empresa_codigo, conta_codigo, total_entradas, total_saidas, observacao, criado_por_nome, criado_por_tipo, criado_em';

// Conciliações que tocam o período (algum item com data entre de e ate) nas contas
// informadas, com TODOS os itens (inclusive os de fora do período).
export async function listarPorPeriodo({ chaveApiId, contaCodigos, de, ate }) {
  if (!chaveApiId || !contaCodigos?.length) return [];
  const { data: tocados, error } = await supabase
    .from('cci_caixa_adm_conciliacao_item')
    .select('conciliacao_id')
    .eq('chave_api_id', chaveApiId)
    .in('conta_codigo', contaCodigos)
    .gte('data', de)
    .lte('data', ate);
  if (error) throw error;
  const ids = [...new Set((tocados || []).map(t => t.conciliacao_id))];
  if (!ids.length) return [];
  const { data, error: e2 } = await supabase
    .from('cci_caixa_adm_conciliacao')
    .select(`${COLS_CAB}, itens:cci_caixa_adm_conciliacao_item(${COLS_ITEM})`)
    .in('id', ids);
  if (e2) throw e2;
  return data || [];
}

// itens: [{ item_chave, lado: 'entrada'|'saida', movimento_conta_codigo, sangria_codigo, data, valor, descricao }]
export async function conciliar({ chaveApiId, empresaCodigo, contaCodigo, itens, observacao, criadoPorNome }) {
  const { data, error } = await supabase.rpc('cci_caixa_adm_conciliar', {
    p_chave_api_id: chaveApiId,
    p_empresa_codigo: empresaCodigo,
    p_conta_codigo: contaCodigo,
    p_itens: itens,
    p_observacao: observacao || null,
    p_criado_por_nome: criadoPorNome || null,
  });
  if (error) {
    if (error.code === '23505') throw new Error('Algum lançamento marcado já foi conciliado (talvez por outra pessoa). Recarregue e tente de novo.');
    throw error;
  }
  return data;
}

export async function desfazer(conciliacaoId) {
  // Sem permissão a RLS não dá erro: só não apaga nada — conferir as linhas apagadas.
  const { data, error } = await supabase.from('cci_caixa_adm_conciliacao').delete().eq('id', conciliacaoId).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Você não pode desfazer esta conciliação (feita pela CCI ou já desfeita).');
}
