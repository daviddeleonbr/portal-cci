// Consulta à API Quality pelas Edge Functions, respeitando o modo da rede
// (chaves_api.modo_quality). Ver _shared/qualityDestinos.js e DECISIONS D48.
import { CAMINHO_SAUDE, REPASSADORES, URL_QUALITY, criarSeletor } from './qualityDestinos.js';
import { CAMINHO_IP, criarAcumulador, ipRecusado } from './qualityUso.js';

export type RedeQuality = { id?: string; chave: string; url_base?: string | null; modo_quality?: string | null };
export const COLUNAS_QUALITY = 'id, chave, url_base, modo_quality';

const urlDe = (id: string) => REPASSADORES.find((r) => r.id === id)?.url;

const seletor = criarSeletor({
  sondar: async (id: string) => {
    const r = await fetch(`${urlDe(id)}/${CAMINHO_SAUDE}`, { signal: AbortSignal.timeout(4_000) });
    await r.body?.cancel();
    return r.ok;
  },
});

// ─── Registro de uso (migration 284, D49) ────────────────────
// Junta em memória e envia poucos segundos depois, fora do caminho da consulta.
// Falha no registro nunca derruba a sincronização.
const uso = criarAcumulador();
let origem = 'servidor';
let envioAgendado = false;
let meuIp = { ip: '', ate: 0 };

// Cada função diz o seu nome uma vez, ao carregar.
export function origemQuality(nome: string) { origem = nome; }

async function medirIp(): Promise<string> {
  if (Date.now() < meuIp.ate) return meuIp.ip;
  const rep = REPASSADORES.find((r) => r.ativo);
  let ip = '';
  try {
    const r = await fetch(`${rep?.url}/${CAMINHO_IP}`, { signal: AbortSignal.timeout(4_000) });
    ip = r.ok ? String((await r.json()).ip || '') : '';
  } catch { /* sem o IP, registra só a contagem */ }
  meuIp = { ip, ate: Date.now() + 5 * 60_000 };
  return ip;
}

async function enviarUso() {
  await new Promise((r) => setTimeout(r, 3_000));
  envioAgendado = false;
  try {
    const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    for (const lote of uso.drenar()) {
      for (const l of lote) {
        if (l.caminho === 'direto' && !l.ip) { l.ip = await medirIp(); l.fonte = l.ip ? 'medido' : ''; }
      }
      const r = await fetch(`${url}/rest/v1/rpc/quality_uso_registrar`, {
        method: 'POST', signal: AbortSignal.timeout(10_000),
        headers: { apikey: key!, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_linhas: lote }),
      });
      await r.body?.cancel();
    }
  } catch { /* fire-and-forget */ }
}

async function registrar(rede: RedeQuality, id: string, resposta: Response | null, copia: Response | null) {
  const texto = copia ? await copia.text().catch(() => '') : '';
  const fixo = REPASSADORES.find((r) => r.id === id);
  const recusado = !fixo && resposta?.status === 403 ? ipRecusado(texto) : '';
  uso.somar({
    chave_api_id: rede.id, origem, caminho: id,
    ip: fixo?.ip || recusado, fonte: fixo ? 'fixo' : recusado ? 'recusado' : '',
    status: resposta?.status || 0,
    erro: !resposta ? 'Falha de conexão' : resposta.ok ? '' : `HTTP ${resposta.status}: ${texto}`,
  });
  if (envioAgendado) return;
  envioAgendado = true;
  const envio = enviarUso();
  (globalThis as any).EdgeRuntime?.waitUntil?.(envio);
}

// `caminho` sem barra inicial: 'VENDA?limite=…'. No modo direto é um fetch simples,
// como sempre foi. No automático, falha de rede ou 5xx com o repassador fora do ar
// repete a consulta (só GET) no outro.
export async function fetchQuality(rede: RedeQuality, caminho: string, init: { signal?: AbortSignal } = {}): Promise<Response> {
  const modo = rede.modo_quality || 'direto';
  const chamar = async (id: string) => {
    const base = urlDe(id) || String(rede.url_base || URL_QUALITY).replace(/\/+$/, '');
    try {
      const r = await fetch(`${base}/${caminho}`, { ...init, headers: { 'x-api-key': rede.chave } });
      registrar(rede, id, r, r.ok ? null : r.clone()).catch(() => {});
      return r;
    } catch (e) {
      registrar(rede, id, null, null).catch(() => {});
      throw e;
    }
  };

  const primeiro = await seletor.escolher(modo);
  let resposta: Response | null = null;
  let erro: unknown = null;
  try { resposta = await chamar(primeiro); } catch (e) { erro = e; }
  if (resposta && resposta.status < 500) return resposta;

  if (modo === 'automatico' && !init.signal?.aborted) {
    seletor.invalidar(primeiro);
    const outro = await seletor.escolher(modo);
    if (outro !== primeiro) {
      await resposta?.body?.cancel();
      return chamar(outro);
    }
  }
  if (resposta) return resposta;
  throw erro;
}
