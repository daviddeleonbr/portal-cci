// ============================================================
// Helper compartilhado pra executar queries no Autosystem
// remoto. Abstrai o transporte: TCP direto OU HTTPS via proxy
// (Cloudflare Tunnel).
// ============================================================
//
// Uso:
//
//   import { obterRede, executarQuery } from '../_shared/autosystem-query.ts';
//
//   const rede = await obterRede(supabase, redeId);
//   const rows = await executarQuery(rede, `
//     select codigo, nome from conta order by codigo
//   `);
//
// Se a rede está em modo TCP, abre uma conexão Postgres e roda a
// query. Se está em modo HTTPS, faz POST /query no proxy do cliente.
//
// LIMITAÇÃO conhecida — encoding:
// Algumas queries usam `convert_to(coluna, 'LATIN1')` pra recuperar
// strings em bancos com `client_encoding=SQL_ASCII`. Esse hack só funciona
// em modo TCP (Deno pg retorna Uint8Array, decodificado por TextDecoder
// no chamador). No HTTPS, o proxy serializa pra JSON (UTF-8) — convert_to
// vai retornar bytea hex, não string. Pra que clientes em modo HTTPS
// funcionem, eles precisam ter o banco em UTF-8 ou as SQLs precisam ser
// ajustadas (sem convert_to).

// deno-lint-ignore-file no-explicit-any
import { Client as PgClient } from 'https://deno.land/x/postgres@v0.17.0/mod.ts';
import { claimsVerificados } from './auth-jwt.ts';

// ─── Limites de tempo (Edge Function morre em ~150s sem resposta) ─────
// Sem isso, ERP inacessível ou query pesada pendurava a função até o limite
// e a query seguia rodando no Postgres de produção do posto.
const CONNECT_TIMEOUT_MS   = 15_000;   // abrir conexão TCP + auth
const STATEMENT_TIMEOUT    = '110s';   // cada query no ERP (TCP); setup pode sobrescrever
const HTTPS_TIMEOUT_MS     = 120_000;  // request ao proxy (modo HTTPS)

async function conectarComTimeout(pg: PgClient): Promise<void> {
  let timer: number | undefined;
  try {
    await Promise.race([
      pg.connect(),
      new Promise<never>((_, rej) => {
        timer = setTimeout(
          () => rej(new Error('Tempo esgotado ao conectar no servidor da rede (15s). Verifique se o banco do cliente está acessível.')),
          CONNECT_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (e) {
    try { await pg.end(); } catch { /* noop */ }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export interface RedeCredenciais {
  id: string;
  nome: string;
  slug: string;
  tipo_conexao: 'tcp' | 'https';
  conexao_ip?: string;
  conexao_porta?: number;
  conexao_banco?: string;
  conexao_usuario?: string;
  conexao_senha?: string;
  conexao_https_url?: string;
  conexao_https_token?: string;
}

export interface QueryOpts {
  /** Encoding inicial do client (só TCP). Default: 'UTF8'. */
  encoding?: 'UTF8' | 'SQL_ASCII' | 'LATIN1';
  /** Statements adicionais a rodar logo após a conexão (só TCP). */
  setup?: string[];
}

// ─── Autorização do chamador (fecha IDOR cross-tenant) ──────────────
// As funções rodam com service_role (que decifra credenciais de QUALQUER
// rede). Sem checar o chamador, um cliente autenticado poderia pedir o
// `rede_id` de outra rede. Aqui validamos o JWT do usuário (mandado pelo
// supabase.functions.invoke): admin acessa qualquer rede; cliente só a
// própria (`as_rede_id` do claim). A assinatura já foi validada pelo gateway.
export class RedeNaoAutorizadaError extends Error {
  constructor(msg = 'Rede não autorizada para este usuário.') { super(msg); this.name = 'RedeNaoAutorizadaError'; }
}
export class PermissaoNegadaError extends Error {
  constructor(perm = '') { super(`Sem permissão para esta ação${perm ? ` (${perm})` : ''}.`); this.name = 'PermissaoNegadaError'; }
}
export class EmpresaNaoAutorizadaError extends Error {
  constructor(codigo?: number | string) { super(`Empresa não autorizada para este usuário${codigo != null ? ` (código ${codigo})` : ''}.`); this.name = 'EmpresaNaoAutorizadaError'; }
}

// Claims com a ASSINATURA conferida (não depende mais do verify_jwt do gateway).
export async function autorizarRede(req: Request, redeId: string): Promise<void> {
  const claims = await claimsVerificados(req);
  if (claims?.cci_tipo === 'admin') return;             // admin: qualquer rede
  const asRedeId = claims?.as_rede_id;
  if (!asRedeId || String(asRedeId) !== String(redeId)) {
    throw new RedeNaoAutorizadaError();
  }
}

// Autorização por-usuário: rede + permissão (basta UMA das listadas) + empresa
// (empresas_permitidas). Admin passa direto. `supabase` = client service_role,
// usado só para mapear empresa_codigo -> clientes.id (a edge function não
// propaga o JWT do usuário pro Postgres, então a checagem é feita aqui em TS).
// empresas_permitidas ausente/vazio no claim = todas as empresas da rede.
export async function autorizarAcesso(
  supabase: any,
  req: Request,
  redeId: string,
  opts: {
    permissoes?: string[];
    empresasCodigos?: (number | string)[];
    // A função trata lista vazia/ausente como "todas as empresas da rede" →
    // usuário com empresas_permitidas restrito TEM que mandar a lista.
    exigirEmpresas?: boolean;
  } = {},
): Promise<void> {
  const claims = await claimsVerificados(req);
  if (claims?.cci_tipo === 'admin') return;

  // 1) Rede
  if (!claims?.as_rede_id || String(claims.as_rede_id) !== String(redeId)) {
    throw new RedeNaoAutorizadaError();
  }

  // 2) Permissão por-feature (OR entre as permissoes passadas)
  if (opts.permissoes && opts.permissoes.length > 0) {
    const perms: string[] = Array.isArray(claims?.cci_permissoes) ? claims.cci_permissoes : [];
    if (!opts.permissoes.some((p) => perms.includes(p))) {
      throw new PermissaoNegadaError(opts.permissoes.join(' ou '));
    }
  }

  // 3) Empresa (empresas_permitidas). Cada empresa_codigo pedido precisa mapear
  // a um `clientes` (mesma rede) cujo id esteja na lista permitida do usuário.
  const permitidas = claims?.empresas_permitidas;
  const restrito = Array.isArray(permitidas) && permitidas.length > 0;
  const pedidas = (opts.empresasCodigos || []).filter((v) => v != null && v !== '');
  if (restrito && opts.exigirEmpresas && pedidas.length === 0) {
    throw new EmpresaNaoAutorizadaError();
  }
  if (restrito && pedidas.length > 0) {
    // Código não numérico não "some" da checagem: recusa (senão passaria vazio).
    if (pedidas.some((v) => !Number.isFinite(Number(v)))) throw new EmpresaNaoAutorizadaError();
    const codigos = [...new Set(pedidas.map(Number))];
    const { data, error } = await supabase
      .from('clientes')
      .select('id, empresa_codigo')
      .eq('as_rede_id', redeId)
      .in('empresa_codigo', codigos);
    if (error) throw new Error('Falha ao validar empresas: ' + error.message);
    const permitidasSet = new Set((permitidas as unknown[]).map(String));
    const idPorCodigo = new Map<number, string>(
      (data || []).map((r: any) => [Number(r.empresa_codigo), String(r.id)]),
    );
    for (const ec of codigos) {
      const cid = idPorCodigo.get(ec);
      if (!cid || !permitidasSet.has(cid)) throw new EmpresaNaoAutorizadaError(ec);
    }
  }
}

// Busca credenciais decifradas via RPC. Lança erro se a rede não existir.
// Se `req` for passado, valida a POSSE da rede pelo chamador (autorizarRede).
export async function obterRede(supabase: any, redeId: string, req?: Request): Promise<RedeCredenciais> {
  if (req) await autorizarRede(req, redeId);
  const { data, error } = await supabase.rpc('as_rede_get_credenciais', { p_id: redeId });
  if (error) throw new Error(`Falha ao buscar credenciais: ${error.message}`);
  const rede = Array.isArray(data) ? data[0] : data;
  if (!rede) throw new Error(`Rede ${redeId} não encontrada`);

  // Default seguro: se tipo_conexao for null/undefined no banco, assume TCP
  if (!rede.tipo_conexao) rede.tipo_conexao = 'tcp';

  // Valida credenciais conforme o modo
  if (rede.tipo_conexao === 'tcp') {
    if (!rede.conexao_ip || !rede.conexao_banco || !rede.conexao_usuario || !rede.conexao_senha) {
      throw new Error('Credenciais TCP incompletas (ip/banco/usuario/senha)');
    }
  } else if (rede.tipo_conexao === 'https') {
    if (!rede.conexao_https_url || !rede.conexao_https_token) {
      throw new Error('Credenciais HTTPS incompletas (url/token)');
    }
  } else {
    throw new Error(`tipo_conexao inválido: ${rede.tipo_conexao}`);
  }
  return rede;
}

// Executa query e devolve `rows[]`. Em ambos os modos a forma do retorno
// é a mesma (lista de objetos chaveados pelos aliases do SQL).
export async function executarQuery(
  rede: RedeCredenciais,
  sql: string,
  params: unknown[] = [],
  opts: QueryOpts = {},
): Promise<Record<string, unknown>[]> {
  if (rede.tipo_conexao === 'https') {
    return executarHttps(rede, sql, params);
  }
  return executarTcp(rede, sql, params, opts);
}

// ─── TCP (modo atual) ───────────────────────────────────────────
async function executarTcp(
  rede: RedeCredenciais,
  sql: string,
  params: unknown[],
  opts: QueryOpts,
): Promise<Record<string, unknown>[]> {
  const pg = new PgClient({
    hostname: rede.conexao_ip!,
    port:     rede.conexao_porta || 5432,
    database: rede.conexao_banco!,
    user:     rede.conexao_usuario!,
    password: rede.conexao_senha!,
    tls:      { enabled: false },
  });
  await conectarComTimeout(pg);
  try {
    const enc = opts.encoding || 'UTF8';
    // queryArray pra evitar parsing de tipos quando só queremos SET
    await pg.queryArray(`set client_encoding to '${enc}'`);
    // Corta query pesada no ERP antes do limite da Edge Function (o servidor
    // cancela sozinho — não fica rodando no Postgres do posto).
    await pg.queryArray(`set statement_timeout = '${STATEMENT_TIMEOUT}'`);
    if (opts.setup) {
      for (const stmt of opts.setup) await pg.queryArray(stmt);
    }
    const result = params.length > 0
      ? await pg.queryObject(sql, params as any[])
      : await pg.queryObject(sql);
    return result.rows as Record<string, unknown>[];
  } finally {
    try { await pg.end(); } catch { /* noop */ }
  }
}

// Executa MÚLTIPLAS queries reusando a mesma conexão TCP. Use isso
// quando a edge function precisa rodar várias SELECTs — economiza
// handshake/auth de N para 1. Em modo HTTPS cada `run()` ainda é uma
// request HTTP separada (não tem como reusar).
//
// Uso:
//   const { bombas, bicos } = await withConexao(rede, async (run) => {
//     const bombas = await run('SELECT ... FROM bomba');
//     const bicos  = await run('SELECT ... FROM bico WHERE id = $1', [bombaId]);
//     return { bombas, bicos };
//   }, { encoding: 'SQL_ASCII' });
export async function withConexao<T>(
  rede: RedeCredenciais,
  callback: (run: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
  opts: QueryOpts = {},
): Promise<T> {
  if (rede.tipo_conexao === 'https') {
    // HTTPS: cada chamada é uma request HTTP. Sem reuso possível.
    const run = (sql: string, params: unknown[] = []) => executarHttps(rede, sql, params);
    return await callback(run);
  }
  const pg = new PgClient({
    hostname: rede.conexao_ip!,
    port:     rede.conexao_porta || 5432,
    database: rede.conexao_banco!,
    user:     rede.conexao_usuario!,
    password: rede.conexao_senha!,
    tls:      { enabled: false },
  });
  await conectarComTimeout(pg);
  try {
    const enc = opts.encoding || 'UTF8';
    await pg.queryArray(`set client_encoding to '${enc}'`);
    // Corta query pesada no ERP antes do limite da Edge Function (o servidor
    // cancela sozinho — não fica rodando no Postgres do posto).
    await pg.queryArray(`set statement_timeout = '${STATEMENT_TIMEOUT}'`);
    if (opts.setup) {
      for (const stmt of opts.setup) await pg.queryArray(stmt);
    }
    const run = async (sql: string, params: unknown[] = []) => {
      const r = params.length > 0
        ? await pg.queryObject(sql, params as any[])
        : await pg.queryObject(sql);
      return r.rows as Record<string, unknown>[];
    };
    return await callback(run);
  } finally {
    try { await pg.end(); } catch { /* noop */ }
  }
}

// ─── Decode universal de bytea (convert_to(coluna, 'LATIN1')) ──────
//
// Em TCP, Deno-pg retorna o bytea como Uint8Array direto.
// Em HTTPS, o proxy Node serializa Buffer pra JSON como
// { type: 'Buffer', data: [byte, byte, ...] }.
// Esta função entende os 2 formatos + string crua (pra colunas
// sem convert_to) e devolve string JS no encoding solicitado.
export function decodeBytea(
  v: unknown,
  encoding: 'windows-1252' | 'latin1' | 'utf-8' = 'windows-1252',
): string {
  if (v == null) return '';
  // TCP (Deno-pg)
  if (v instanceof Uint8Array) return new TextDecoder(encoding).decode(v);
  // HTTPS (Node-pg serializado em JSON)
  if (typeof v === 'object' && (v as any)?.type === 'Buffer' && Array.isArray((v as any).data)) {
    return new TextDecoder(encoding).decode(new Uint8Array((v as any).data));
  }
  // Array de bytes puro
  if (Array.isArray(v) && v.every((x) => typeof x === 'number')) {
    return new TextDecoder(encoding).decode(new Uint8Array(v as number[]));
  }
  // Já é string ou outro primitivo
  return String(v);
}

// Atalho: aplica decodeBytea só nas colunas marcadas como text em
// uma row. Mantém as outras intactas.
export function decodeRowText(
  row: Record<string, unknown>,
  textColumns: Set<string>,
  encoding: 'windows-1252' | 'latin1' | 'utf-8' = 'windows-1252',
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = textColumns.has(k) ? decodeBytea(v, encoding) : v;
  }
  return out;
}

// Normaliza a URL do proxy:
//   - Adiciona `https://` se faltar scheme (UI permite cadastrar
//     `cliente.exemplo.com.br` sem o prefixo).
//   - Remove barras finais.
function normalizarUrlProxy(raw: string): string {
  let url = String(raw || '').trim();
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  return url.replace(/\/+$/, '');
}

// ─── HTTPS (proxy via Cloudflare Tunnel) ────────────────────────
async function executarHttps(
  rede: RedeCredenciais,
  sql: string,
  params: unknown[],
): Promise<Record<string, unknown>[]> {
  const base = normalizarUrlProxy(rede.conexao_https_url!);
  const url = `${base}/query`;
  let resp: Response;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${rede.conexao_https_token}`,
        'Content-Type':  'application/json',
      },
      body: JSON.stringify({ sql, params }),
      signal: AbortSignal.timeout(HTTPS_TIMEOUT_MS),
    });
  } catch (e) {
    if ((e as Error)?.name === 'TimeoutError') {
      throw new Error('Tempo esgotado aguardando o servidor da rede (120s). Tente um período menor.');
    }
    throw new Error('Não foi possível conectar ao servidor da rede (túnel/proxy indisponível).');
  }
  const text = await resp.text();
  const ct = resp.headers.get('content-type') || '';
  const server = resp.headers.get('server') || '';
  const cfRay = resp.headers.get('cf-ray') || '';

  // Diagnóstico detalhado em caso de resposta não-JSON. Inclui headers que
  // ajudam a saber se a request bateu no Cloudflare (server: cloudflare,
  // cf-ray) e nunca chegou no proxy — caso típico: rota não publicada,
  // proxy fora do ar, ou /query servido como HTML.
  if (!text || !ct.includes('json')) {
    const ehHtml = ct.includes('html') || /^\s*<(!doctype|html)/i.test(text || '');
    const gateway = resp.status === 502 || resp.status === 503 || resp.status === 504;
    // Caso típico: túnel/proxy do cliente fora do ar. O Cloudflare responde com
    // 502/503/504 (ou uma página HTML) — inútil despejar o HTML pro usuário.
    if (gateway || (ehHtml && server.includes('cloudflare'))) {
      throw new Error(
        `Não foi possível conectar ao servidor da rede (HTTP ${resp.status}). ` +
        `O túnel de conexão do cliente parece estar offline ou indisponível. ` +
        `Verifique se o agente de conexão (Cloudflare Tunnel) e o serviço de banco de dados do cliente estão ativos.`
      );
    }
    // Detalhe completo (com a URL do proxy) só no log do servidor — a URL é
    // dado de infraestrutura do cliente e não deve voltar pro navegador.
    const snippet = (text || '').replace(/\s+/g, ' ').slice(0, 300) || '<vazio>';
    console.error(`[autosystem-query] proxy sem JSON: HTTP ${resp.status} ct="${ct}" server="${server}" cf-ray="${cfRay}" url=${url} corpo=${snippet}`);
    throw new Error(
      `O servidor da rede respondeu num formato inesperado (HTTP ${resp.status}). ` +
      `Verifique se o agente de conexão do cliente está atualizado e ativo.`
    );
  }

  let json: any;
  try { json = JSON.parse(text); }
  catch { throw new Error(`Proxy retornou JSON inválido (HTTP ${resp.status}): ${text.slice(0, 300)}`); }

  if (!resp.ok) {
    throw new Error(json?.error || `Proxy HTTP ${resp.status}`);
  }
  if (!Array.isArray(json?.rows)) {
    throw new Error('Proxy retornou JSON sem campo `rows`');
  }
  return json.rows;
}
