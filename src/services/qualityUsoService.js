// Registro e relatório de uso da API Quality (migration 284, DECISIONS D49).
// O registro nunca atrapalha a consulta: junta em memória, envia a cada 30 s e
// ignora qualquer falha.
import { supabase } from '../lib/supabase';
import { REPASSADORES } from '../../supabase/functions/_shared/qualityDestinos.js';
import { CAMINHO_IP, criarAcumulador, ipRecusado } from '../../supabase/functions/_shared/qualityUso.js';

const INTERVALO_MS = 30_000;
const AMOSTRAS_POR_ENVIO = 3;

const acumulador = criarAcumulador();
const diretas = new Set();   // redes com consulta direta sem IP conhecido desde o último envio
let timer = null;
let desligado = false;       // RPC inexistente (migration não aplicada) ou sem permissão

// A Vercel não informa o IP de saída, mas usa poucos (3 IPs em 210 sondagens, 30/12/2026).
// Algumas sondagens por envio, que passam pelo
// mesmo tipo de rewrite e param no repassador (não chegam à Quality), dão uma amostra.
async function amostrarIps() {
  const redes = [...diretas]; diretas.clear();
  const rota = REPASSADORES.find((r) => r.ativo)?.rota;
  if (!redes.length || !rota) return;
  await Promise.all(Array.from({ length: AMOSTRAS_POR_ENVIO }, async (_, i) => {
    try {
      const res = await fetch(`${rota}/${CAMINHO_IP}`, { cache: 'no-store', signal: AbortSignal.timeout(4_000) });
      const { ip } = await res.json();
      if (res.ok && ip) acumulador.somar({ chave_api_id: redes[i % redes.length], caminho: 'direto', ip, fonte: 'amostra' });
    } catch { /* amostra é opcional */ }
  }));
}

async function enviar({ amostrar = true } = {}) {
  clearTimeout(timer); timer = null;
  if (desligado) return;
  try {
    if (amostrar) await amostrarIps();
    for (const lote of acumulador.drenar()) {
      const { error } = await supabase.rpc('quality_uso_registrar', { p_linhas: lote });
      if (error && ['PGRST202', '42883', '42501'].includes(error.code)) desligado = true;
    }
  } catch { /* fire-and-forget */ }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && !acumulador.vazio) enviar({ amostrar: false });
  });
}

function registrar(destino, res, erro) {
  if (desligado || !destino?.redeId) return;
  const fixo = REPASSADORES.find((r) => r.id === destino.id);
  const recusado = !fixo && res?.status === 403 ? ipRecusado(erro) : '';
  acumulador.somar({
    chave_api_id: destino.redeId, caminho: destino.id,
    ip: fixo?.ip || recusado, fonte: fixo ? 'fixo' : recusado ? 'recusado' : '',
    status: res?.status || 0, erro,
  });
  if (!fixo && !recusado) diretas.add(destino.redeId); // IP desconhecido: vale amostrar
  if (!timer) timer = setTimeout(enviar, INTERVALO_MS);
}

// fetch à Quality com registro. destino: { id, redeId } (ver qualityModoService)
export async function fetchComRegistro(destino, url, init) {
  let res;
  try { res = await fetch(url, init); }
  catch (e) { registrar(destino, null, e?.name === 'TimeoutError' ? 'Sem resposta no tempo limite' : 'Falha de conexão'); throw e; }
  if (res.ok) registrar(destino, res, '');
  else res.clone().text().catch(() => '').then((t) => registrar(destino, res, `HTTP ${res.status}: ${t}`));
  return res;
}

// ─── Admin → Uso da API Quality ──────────────────────────────
async function lerRpc(nome, params) {
  await enviar({ amostrar: false }); // inclui o que esta aba acabou de consultar
  const { data, error } = await supabase.rpc(nome, params);
  if (error?.code === 'PGRST202') throw new Error('Falta aplicar a migration 284 no banco.');
  if (error) throw error;
  return data;
}

export function relatorioUsoQuality({ de, ate, redeId }) {
  return lerRpc('quality_uso_relatorio', { p_de: de.toISOString(), p_ate: ate.toISOString(), p_chave_api_id: redeId || null });
}

// grao: minuto | hora | dia | semana | mes → [{ inicio, consultas, recusadas, erros }]
export function serieUsoQuality({ grao, redeId }) {
  return lerRpc('quality_uso_serie', { p_grao: grao, p_chave_api_id: redeId || null });
}
