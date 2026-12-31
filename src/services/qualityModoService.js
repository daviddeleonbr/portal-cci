// Por onde as telas consultam a API Quality, rede a rede (chaves_api.modo_quality,
// migration 283, DECISIONS D48). A regra de escolha é pura e fica em
// supabase/functions/_shared/qualityDestinos.js, a mesma das Edge Functions.
import { supabase } from '../lib/supabase';
import { fetchComRegistro } from './qualityUsoService';
import { CAMINHO_SAUDE, REPASSADORES, criarSeletor } from '../../supabase/functions/_shared/qualityDestinos.js';

export const ROTA_DIRETA = '/api/quality';
const VALIDADE_MODOS_MS = 60_000;   // troca feita no admin chega às telas abertas em ~1 min
const ESPERA_MAX_MS = 3_000;        // banco lento não segura a tela: segue no direto

const rotaDe = (id) => REPASSADORES.find((r) => r.id === id)?.rota || ROTA_DIRETA;

const seletor = criarSeletor({
  sondar: async (id) => (await fetch(`${rotaDe(id)}/${CAMINHO_SAUDE}`, {
    cache: 'no-store', signal: AbortSignal.timeout(4_000),
  })).ok,
});

// ─── Modo de cada chave ──────────────────────────────────────
let modos = null;      // Map chave → { modo, redeId } (só as redes que a sessão enxerga, pela RLS)
let lidoEm = 0;
let leitura = null;
const chavesNovas = new Map(); // chave ainda não salva → id da rede que vai recebê-la

function lerModos() {
  if (!leitura) {
    leitura = Promise.resolve(supabase.from('chaves_api').select('id, chave, modo_quality').is('excluida_em', null))
      .then(({ data, error }) => { if (!error) modos = new Map((data || []).map((r) => [r.chave, { modo: r.modo_quality, redeId: r.id }])); })
      .catch(() => { /* fica com o último modo lido; sem nenhum, direto */ })
      .finally(() => { lidoEm = Date.now(); leitura = null; });
  }
  return leitura;
}

async function redeDaChave(apiKey) {
  const vencido = Date.now() - lidoEm > VALIDADE_MODOS_MS;
  if (vencido) {
    const l = lerModos();
    if (!modos?.has(apiKey)) await Promise.race([l, new Promise((r) => setTimeout(r, ESPERA_MAX_MS))]);
  } else if (leitura && !modos?.has(apiKey)) {
    await Promise.race([leitura, new Promise((r) => setTimeout(r, ESPERA_MAX_MS))]);
  }
  const salva = modos?.get(apiKey);
  if (salva) return salva;
  const redeId = chavesNovas.get(apiKey);
  const daRede = redeId && [...(modos?.values() || [])].find((r) => r.redeId === redeId);
  return daRede || { modo: 'direto', redeId: null };
}

// Troca de chave: a nova é testada antes de ser salva e, sem isto, sairia pelo
// direto (chave desconhecida), gastando IPs variáveis mesmo com a rede no repassador.
export function usarCaminhoDaRede(apiKey, redeId) {
  if (apiKey && redeId) chavesNovas.set(apiKey, redeId);
}

// → { id, rota, redeId } para a próxima consulta desta chave
export async function destinoDaChave(apiKey) {
  const { modo, redeId } = await redeDaChave(apiKey);
  const id = await seletor.escolher(modo);
  return { id, rota: rotaDe(id), redeId };
}

export function avisarFalha(id) { seletor.invalidar(id); }

// ─── Admin → Configurações → API Quality ─────────────────────
export async function listarModosQuality() {
  const { data, error } = await supabase
    .from('chaves_api')
    .select('id, nome, ativo, chave, modo_quality')
    .is('excluida_em', null)
    .order('nome');
  if (error?.code === '42703') throw new Error('Falta aplicar a migration 283 no banco. Até lá, todas as redes seguem no modo Direto.');
  if (error) throw error;
  return data || [];
}

export async function salvarModoQuality(id, modo) {
  const { data, error } = await supabase
    .from('chaves_api').update({ modo_quality: modo }).eq('id', id).select('id, modo_quality').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Sem permissão para alterar esta rede.');
  lidoEm = 0; // esta aba passa a usar já na próxima consulta
  return data;
}

// Uma consulta simples por um caminho específico, sem mexer no modo da rede.
export async function testarCaminhoQuality(apiKey, id) {
  const { redeId } = await redeDaChave(apiKey);
  const inicio = performance.now();
  const ms = () => Math.round(performance.now() - inicio);
  try {
    const res = await fetchComRegistro({ id, redeId }, `${rotaDe(id)}/EMPRESAS?limite=1`, {
      headers: { 'x-api-key': apiKey }, cache: 'no-store', signal: AbortSignal.timeout(20_000),
    });
    const corpo = await res.text();
    if (id !== 'direto' && res.headers.get('x-repassador') !== id) {
      return { ok: false, ms: ms(), erro: `O repassador não respondeu (HTTP ${res.status}).` };
    }
    if (!res.ok) return { ok: false, ms: ms(), erro: `A Quality respondeu HTTP ${res.status}: ${corpo.slice(0, 160)}` };
    let lista;
    try { lista = JSON.parse(corpo)?.resultados; } catch { /* veio HTML */ }
    if (!Array.isArray(lista)) return { ok: false, ms: ms(), erro: 'Resposta inesperada: não veio a lista de empresas.' };
    return { ok: true, ms: ms() };
  } catch (e) {
    return { ok: false, ms: ms(), erro: e?.name === 'TimeoutError' ? 'Sem resposta em 20 segundos.' : 'Falha de conexão.' };
  }
}
