// Consulta à API Quality pelas Edge Functions, respeitando o modo da rede
// (chaves_api.modo_quality). Ver _shared/qualityDestinos.js e DECISIONS D48.
import { CAMINHO_SAUDE, REPASSADORES, URL_QUALITY, criarSeletor } from './qualityDestinos.js';

export type RedeQuality = { chave: string; url_base?: string | null; modo_quality?: string | null };
export const COLUNAS_QUALITY = 'chave, url_base, modo_quality';

const urlDe = (id: string) => REPASSADORES.find((r) => r.id === id)?.url;

const seletor = criarSeletor({
  sondar: async (id: string) => {
    const r = await fetch(`${urlDe(id)}/${CAMINHO_SAUDE}`, { signal: AbortSignal.timeout(4_000) });
    await r.body?.cancel();
    return r.ok;
  },
});

// `caminho` sem barra inicial: 'VENDA?limite=…'. No modo direto é um fetch simples,
// como sempre foi. No automático, falha de rede ou 5xx com o repassador fora do ar
// repete a consulta (só GET) no outro.
export async function fetchQuality(rede: RedeQuality, caminho: string, init: { signal?: AbortSignal } = {}): Promise<Response> {
  const modo = rede.modo_quality || 'direto';
  const chamar = (id: string) => {
    const base = urlDe(id) || String(rede.url_base || URL_QUALITY).replace(/\/+$/, '');
    return fetch(`${base}/${caminho}`, { ...init, headers: { 'x-api-key': rede.chave } });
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
