// Boa Vista e-extrato (BPO › Conciliação de caixas › Diagnosticar › API Boa Vista).
// A config fica em `boavista_eextrato_config` (uma por rede). O navegador só lê
// as colunas não secretas; gravar, testar e consultar passa pela Edge Function
// `boavista-eextrato`, que guarda e usa as credenciais no servidor.
import { supabase } from '../lib/supabase';

const COLS = 'id, chave_api_id, as_rede_id, url_base, lojas, ativo, tem_credencial, ultimo_teste_em, ultimo_teste_ok, ultimo_teste_msg, atualizado_em';

async function erroDaFuncao(error, padrao) {
  try {
    const corpo = await error?.context?.json?.();
    if (corpo?.error) return new Error(corpo.detail ? `${corpo.error} (${corpo.detail})` : corpo.error);
  } catch { /* corpo não-JSON */ }
  return new Error(error?.message || padrao);
}

async function chamar(body, padrao) {
  const { data, error } = await supabase.functions.invoke('boavista-eextrato', { body });
  if (error) throw await erroDaFuncao(error, padrao);
  if (data?.error) throw new Error(data.error);
  return data;
}

// rede = { tipo: 'webposto'|'autosystem', id }
export async function buscarConfig(rede) {
  if (!rede?.id) return null;
  const col = rede.tipo === 'webposto' ? 'chave_api_id' : 'as_rede_id';
  const { data, error } = await supabase.from('boavista_eextrato_config').select(COLS).eq(col, rede.id).maybeSingle();
  if (error) throw error;
  return data;
}

// Chaves em branco mantêm as atuais.
export async function salvarConfig(rede, { chaveAcesso, chaveSecreta, urlBase, lojas, ativo } = {}) {
  return chamar({
    acao: 'salvar', rede,
    chave_acesso: chaveAcesso || undefined,
    chave_secreta: chaveSecreta || undefined,
    url_base: urlBase || undefined,
    lojas, ativo,
  }, 'Falha ao salvar a configuração da Boa Vista');
}

export async function excluirConfig(rede) {
  return chamar({ acao: 'excluir', rede }, 'Falha ao excluir a configuração da Boa Vista');
}

export async function testarConexao(rede, data) {
  return chamar({ acao: 'testar', rede, data }, 'Falha ao testar a conexão com a Boa Vista');
}

// servico: venda | vendaDetalhada | pagamento | ajuste | recebivel
export async function consultar(rede, { servico = 'venda', dataDe, dataAte, tipoData = 'venda', codigoLoja, statusConciliacao, maxPaginas } = {}) {
  return chamar({
    acao: 'consultar', rede, servico,
    data_de: dataDe, data_ate: dataAte, tipo_data: tipoData,
    codigo_loja: codigoLoja || undefined,
    status_conciliacao: statusConciliacao || undefined,
    max_paginas: maxPaginas || undefined,
  }, 'Falha ao consultar a Boa Vista');
}
