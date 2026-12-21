// ============================================================
// NFS-e Nacional — API de Distribuição do ADN para contribuintes (migration 266).
//
//   GET {ADN}/contribuintes/DFe/{NSU}?cnpjConsulta={CNPJ}&lote=true
//       documentos (NFS-e e eventos) em que o CNPJ é prestador, tomador ou
//       intermediário, a partir do NSU — EXCLUSIVE (Swagger: começa em 0 e
//       segue pedindo o último NSU recebido). Certificado da mesma RAIZ dispensa
//       procuração (manual v1.1, 03/11/2026). cnpjConsulta vai SEMPRE: sem ele o
//       ADN responde 400 REJEICAO com Erros vazio (visto em 21/12/2026).
//       404 + E2220/E2230 = não há mais documentos.
//       Resposta: { TipoConsulta, StatusProcessamento, LoteDFe: [{ NSU,
//       ChaveAcesso, TipoDocumento ('NFSE'…), ArquivoXml (gzip+base64) }], Alertas, Erros }
//   GET {ADN}/danfse/{chave}        PDF da nota (DANFSe) — rota existe (503 quando fora do ar)
//
// mTLS com o A1 já no início da conexão; o servidor usa Let's Encrypt (Root YR).
// Passa pela mesma ponte Node da SEFAZ (api/sefaz.js, modo GET) — o .pfx vive
// só durante a chamada. Os nomes dos campos da resposta vêm do Swagger (que só
// abre com certificado): lidos sem diferenciar maiúsculas, com alternativas.
// NFSE_ADN_URL (opcional) troca o ambiente, ex.: https://adn.producaorestrita.nfse.gov.br
// ============================================================
// deno-lint-ignore-file no-explicit-any
import { ErroSefaz, deBase64, type Credencial } from './sefaz.ts';

const URL_ADN = (Deno.env.get('NFSE_ADN_URL') || 'https://adn.nfse.gov.br').replace(/\/+$/, '');

export interface DocAdn { nsu: number; chave: string | null; tipo: string; xml: string; geradoEm: string | null }

/** Campo de objeto sem diferenciar maiúsculas (aceita nomes alternativos). */
function campo(obj: any, ...nomes: string[]) {
  if (!obj || typeof obj !== 'object') return undefined;
  const chaves = Object.keys(obj);
  for (const n of nomes) {
    const k = chaves.find((x) => x.toLowerCase() === n.toLowerCase());
    if (k !== undefined && obj[k] !== undefined && obj[k] !== null) return obj[k];
  }
  return undefined;
}

const textoErros = (lista: any) => (Array.isArray(lista) ? lista : [])
  .map((e) => [campo(e, 'Codigo', 'codigo'), campo(e, 'Descricao', 'descricao', 'mensagem')].filter(Boolean).join(' '))
  .filter(Boolean).join('; ');

async function getAdn(c: Credencial, caminho: string): Promise<{ status: number; tipo: string; texto?: string; base64?: string }> {
  const ponte = Deno.env.get('SEFAZ_PONTE_URL') || '';
  const segredo = Deno.env.get('SEFAZ_PONTE_SEGREDO') || '';
  if (!ponte || segredo.length < 16) throw new ErroSefaz(500, 'A ligação com a Receita ainda não foi configurada (SEFAZ_PONTE_URL / SEFAZ_PONTE_SEGREDO).');
  let r: Response;
  try {
    r = await fetch(ponte, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${segredo}` },
      body: JSON.stringify({ metodo: 'GET', url: `${URL_ADN}${caminho}`, pfx: c.pfxB64, senha: c.senha }),
      signal: AbortSignal.timeout(35_000),
    });
  } catch (e) {
    const m = (e as Error)?.name === 'TimeoutError' ? 'a Receita demorou mais de 30 segundos' : (e as Error)?.message || String(e);
    throw new ErroSefaz(502, `Não consegui conectar na NFS-e Nacional: ${m}`);
  }
  const j = await r.json().catch(() => ({} as any));
  if (!r.ok) throw new ErroSefaz(502, j?.error || `A ligação com a Receita respondeu ${r.status}.`);
  return { status: Number(j.status) || 0, tipo: String(j.tipo || ''), texto: j.texto, base64: j.base64 };
}

/** ArquivoXml: base64 do gzip (o usual) ou do XML puro. */
async function decodificarXml(b64: string): Promise<string> {
  const bytes = deBase64(b64);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const fluxo = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(fluxo).text();
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Um passo da distribuição a partir do NSU. fim=true: não há mais documentos.
 * Rejeição (certificado, CNPJ, procuração…) vira ErroSefaz com o código do ADN.
 */
export async function distribuicao(c: Credencial, nsu: number, cnpjConsulta: string) {
  const p = new URLSearchParams({ lote: 'true' });
  p.set('cnpjConsulta', cnpjConsulta || c.cnpj);
  const qs = `?${p}`;
  // O ADN às vezes derruba a conexão em consultas seguidas (ECONNRESET): tenta de novo
  const caminho = `/contribuintes/DFe/${Math.max(0, Math.trunc(nsu))}${qs}`;
  let r: Awaited<ReturnType<typeof getAdn>> | null = null;
  for (let tentativa = 1; ; tentativa++) {
    try { r = await getAdn(c, caminho); break; }
    catch (e) {
      if (tentativa >= 3 || !/ECONNRESET|socket hang up|ETIMEDOUT/i.test((e as Error).message)) throw e;
      await new Promise((ok) => setTimeout(ok, 4000 * tentativa));
    }
  }
  let j: any = null;
  try { j = r.texto ? JSON.parse(r.texto) : null; } catch { j = null; }
  if (!j) {
    if (r.status === 404) return { fim: true, docs: [] as DocAdn[], tipoConsulta: null };
    throw new ErroSefaz(502, r.status === 403 || r.status === 401
      ? 'A Receita recusou o certificado. Confira se é o A1 da empresa e se está válido.'
      : `A NFS-e Nacional respondeu ${r.status}. Tente de novo em alguns minutos.`);
  }
  const erros = campo(j, 'Erros', 'erros') || [];
  const codigos = (Array.isArray(erros) ? erros : []).map((e: any) => String(campo(e, 'Codigo', 'codigo') || ''));
  const status = String(campo(j, 'StatusProcessamento', 'status') || '');
  const lote = campo(j, 'LoteDFe', 'loteDFe', 'Lote', 'documentos') || [];
  const tipoConsulta = campo(j, 'TipoConsulta') ?? null;

  if (codigos.some((k) => k === 'E2220' || k === 'E2230') || /NENHUM/i.test(status) || (r.status === 404 && !lote.length)) {
    return { fim: true, docs: [] as DocAdn[], tipoConsulta };
  }
  if ((Array.isArray(erros) && erros.length) || /REJEI/i.test(status) || r.status >= 400) {
    // Sem código legível: vai um trecho da resposta (sem o lote) para diagnóstico
    const motivo = textoErros(erros) || textoErros(campo(j, 'Mensagens', 'mensagens', 'Alertas', 'alertas'))
      || `${status || `HTTP ${r.status}`} — resposta: ${JSON.stringify({ ...j, LoteDFe: undefined }).slice(0, 400)}`;
    throw new ErroSefaz(400, `A NFS-e Nacional recusou a consulta: ${motivo}`);
  }
  const docs: DocAdn[] = [];
  for (const d of (Array.isArray(lote) ? lote : [])) {
    const arq = campo(d, 'ArquivoXml', 'arquivoXml', 'Xml', 'xml');
    if (!arq) continue;
    docs.push({
      nsu: Number(campo(d, 'NSU', 'nsu')) || 0,
      chave: (String(campo(d, 'ChaveAcesso', 'chaveAcesso') || '').replace(/\D/g, '')) || null,
      tipo: String(campo(d, 'TipoDocumento', 'tipoDocumento') || ''),
      xml: await decodificarXml(String(arq)),
      geradoEm: campo(d, 'DataHoraGeracao', 'dataHoraGeracao') || null,
    });
  }
  return { fim: docs.length === 0, docs, tipoConsulta };
}

/** Diagnóstico (só CCI): GET cru num caminho do ADN → status e começo da resposta. */
export async function getAdnCru(c: Credencial, caminho: string, limite = 1500) {
  const r = await getAdn(c, caminho);
  return { caminho, status: r.status, tipo: r.tipo, corpo: (r.texto ?? (r.base64 ? `[binário ${r.base64.length} b64]` : '')).slice(0, limite) };
}

/** PDF (DANFSe) da nota, em base64. */
export async function danfse(c: Credencial, chave: string): Promise<string> {
  const r = await getAdn(c, `/danfse/${chave}`);
  if (r.base64 && r.status < 400) return r.base64;
  if (r.status === 404) throw new ErroSefaz(404, 'A Receita não tem o PDF desta nota. Baixe o XML.');
  if (r.status === 503) throw new ErroSefaz(503, 'O serviço de PDF da Receita está fora do ar agora. Tente mais tarde ou baixe o XML.');
  throw new ErroSefaz(502, `Não consegui o PDF na NFS-e Nacional (HTTP ${r.status}). Baixe o XML.`);
}
