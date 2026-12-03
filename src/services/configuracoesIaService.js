import { supabase } from '../lib/supabase';

// CRUD do singleton `configuracoes_ia` (tela de Configurações do admin).
// A chave Anthropic é só de escrita: o navegador nunca lê `api_key` (migration
// 249 tirou o SELECT da coluna) — vê só `tem_chave`. Quem usa a chave é o
// ia-proxy, server-side.

const COLS = 'id, modelo, max_tokens, adaptive_thinking, ativo, tem_chave, atualizado_em, atualizado_por';

const DEFAULTS = {
  id: 1,
  modelo: 'claude-opus-4-7',
  max_tokens: 20000,
  adaptive_thinking: true,
  ativo: true,
  tem_chave: false,
};

export async function obterConfiguracaoIa() {
  const { data, error } = await supabase
    .from('configuracoes_ia')
    .select(COLS)
    .eq('id', 1)
    .maybeSingle();
  if (error) throw new Error('Falha ao carregar configurações de IA: ' + error.message);
  return { ...DEFAULTS, ...(data || {}) };
}

// `campos.api_key` vazio/ausente = mantém a chave atual (o campo da tela vem
// sempre vazio, já que a chave não é lida de volta).
export async function salvarConfiguracaoIa(campos, atualizadoPor = null) {
  const payload = {
    modelo:            campos.modelo || DEFAULTS.modelo,
    max_tokens:        Number.isFinite(Number(campos.max_tokens)) ? Number(campos.max_tokens) : DEFAULTS.max_tokens,
    adaptive_thinking: !!campos.adaptive_thinking,
    ativo:             campos.ativo !== false,
    atualizado_em:     new Date().toISOString(),
    atualizado_por:    atualizadoPor,
  };
  const chave = String(campos.api_key || '').trim();
  if (chave) payload.api_key = chave;

  // update + insert (não upsert): o upsert do PostgREST lê as colunas de volta
  // no ON CONFLICT e a api_key não é mais legível pelo navegador.
  const { data, error } = await supabase
    .from('configuracoes_ia')
    .update(payload)
    .eq('id', 1)
    .select(COLS);
  if (error) throw new Error('Falha ao salvar configurações de IA: ' + error.message);
  if (data && data.length > 0) return { ...DEFAULTS, ...data[0] };

  const { data: novo, error: errIns } = await supabase
    .from('configuracoes_ia')
    .insert({ id: 1, ...payload })
    .select(COLS)
    .single();
  if (errIns) throw new Error('Falha ao salvar configurações de IA: ' + errIns.message);
  return { ...DEFAULTS, ...novo };
}
