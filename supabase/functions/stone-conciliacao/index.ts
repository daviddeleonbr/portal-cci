// stone-conciliacao — Stone como parceira conciliadora da CCI. SÓ admin N3.
// ============================================================
// Toda conversa com a Stone passa por aqui: client_secret, senhas dos
// consentimentos e tokens ficam no servidor (Vault / stone_tokens) e nunca vão
// ao navegador. O resultado (arquivos do dia) é gravado nas tabelas stone_*,
// que o portal lê direto via RLS (cci_is_admin_n3).
//
// Body: { acao, ...params }
//   status                    → config (sem segredos) + URL do webhook
//   salvar_config             → { client_id?, client_secret?, layout?, gerar_webhook_token? }
//   solicitar_consentimento   → { documento, affiliation_code?, cliente_id?, nome?, estabelecimento_id? }
//   atualizar_estabelecimento → { id, cliente_id?, nome?, stone_codes?, payment_profile_id?, poi_types? }
//   excluir_estabelecimento   → { id }
//   testar                    → { estabelecimento_id } (gera um token novo)
//   baixar                    → { estabelecimento_id, dataInicial, dataFinal, forcar? }
//                               Para antes do limite de tempo e devolve `pendente: true`
//                               — o front chama de novo até terminar.
//   importar_arquivo          → { conteudo (XML/JSON), estabelecimento_id? }
//                               Arquivo baixado do portal Stone (útil antes da parceria).
// ============================================================
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { CORS, json } from "../_shared/auth-jwt.ts";
import { hojeBR } from "../_shared/dataBR.ts";
import {
  STONE_API, ErroStone, POI_TYPES, setSegredo, getSegredo, obterToken, baixarExtrato,
  parsearExtrato, gravarArquivo, type Unidade,
} from "../_shared/stone.ts";

const MAX_DIAS = 62;
const ORCAMENTO_MS = 100_000; // para antes do limite da Edge Function (150s)

function claimsDoToken(req: Request): Record<string, unknown> | null {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const partes = token.split(".");
  if (partes.length !== 3) return null;
  try { return JSON.parse(atob(partes[1].replace(/-/g, "+").replace(/_/g, "/"))); }
  catch { return null; }
}

const admin = (): SupabaseClient =>
  createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const soDigitos = (s: unknown) => String(s ?? "").replace(/\D/g, "");
const ISO = /^\d{4}-\d{2}-\d{2}$/;

function gerarToken(): string {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
}

async function urlWebhook(sb: SupabaseClient): Promise<string | null> {
  const t = await getSegredo(sb, "webhook_token");
  return t ? `${Deno.env.get("SUPABASE_URL")}/functions/v1/stone-webhook?t=${t}` : null;
}

async function config(sb: SupabaseClient) {
  const { data, error } = await sb.from("stone_config").select("*").eq("id", 1).maybeSingle();
  if (error) throw new Error("Falha ao ler a configuração da Stone: " + error.message);
  return data || { id: 1, layout: "2.2", tem_client_secret: false, tem_webhook_token: false };
}

async function salvarConfig(sb: SupabaseClient, body: Record<string, unknown>) {
  const patch: Record<string, unknown> = { id: 1 };
  if (typeof body.client_id === "string") patch.client_id = body.client_id.trim() || null;
  if (typeof body.layout === "string" && ["2.2", "2.4", "2.5"].includes(body.layout)) patch.layout = body.layout;
  if (typeof body.client_secret === "string" && body.client_secret.trim()) {
    await setSegredo(sb, "client_secret", body.client_secret.trim());
    patch.tem_client_secret = true;
  }
  const atual = await config(sb);
  if (body.gerar_webhook_token || !atual.tem_webhook_token) {
    await setSegredo(sb, "webhook_token", gerarToken());
    patch.tem_webhook_token = true;
  }
  const { error } = await sb.from("stone_config").upsert(patch);
  if (error) throw new Error("Falha ao salvar a configuração: " + error.message);
  return { ok: true };
}

async function solicitarConsentimento(sb: SupabaseClient, body: Record<string, unknown>) {
  const documento = soDigitos(body.documento);
  if (!/^\d{11}$|^\d{14}$/.test(documento)) throw new ErroStone("Informe um CNPJ (14 dígitos) ou CPF (11 dígitos).", 400);
  const affiliation = soDigitos(body.affiliation_code) || null;
  const cfg = await config(sb);
  const secret = await getSegredo(sb, "client_secret");
  if (!cfg.client_id || !secret) throw new ErroStone("Configure o Client ID e o Client Secret da parceria Stone antes.", 400);
  const webhookUrl = await urlWebhook(sb);
  if (!webhookUrl?.startsWith("https://")) throw new ErroStone("URL do webhook indisponível (precisa ser HTTPS).", 400);

  const payload: Record<string, unknown> = { clientId: cfg.client_id, clientSecret: secret, document: documento, webhookUrl };
  if (affiliation) payload.affiliationCode = affiliation;
  const r = await fetch(`${STONE_API}/v2/merchant/consents`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
  });
  const txt = await r.text();
  let resp: Record<string, unknown> = {};
  try { resp = JSON.parse(txt); } catch { /* */ }
  if (!r.ok) {
    const msg = (resp.message as string) || (resp.error as string) || txt.slice(0, 300) || `HTTP ${r.status}`;
    const dica = /affiliationcode/i.test(msg) ? " Informe o StoneCode do lojista." : "";
    throw new ErroStone(`Stone recusou o pedido (${r.status}): ${msg}.${dica}`, 502);
  }
  const consentId = String(resp.consentId ?? resp.consent_id ?? "");
  const linha: Record<string, unknown> = {
    documento, affiliation_code: affiliation, consent_id: consentId || null,
    status: "solicitado", solicitado_em: new Date().toISOString(), erro: null,
    username: null, tem_senha: false,
  };
  if (body.cliente_id) linha.cliente_id = body.cliente_id;
  if (typeof body.nome === "string") linha.nome = body.nome.trim() || null;

  // Reenvio para um estabelecimento existente: novo consent_id (a senha antiga deixa de valer aqui).
  if (body.estabelecimento_id) {
    const { data: atual } = await sb.from("stone_estabelecimentos").select("stone_codes").eq("id", body.estabelecimento_id).maybeSingle();
    if (affiliation && atual && !atual.stone_codes.includes(affiliation)) linha.stone_codes = [...atual.stone_codes, affiliation];
    const { error } = await sb.from("stone_estabelecimentos").update(linha).eq("id", body.estabelecimento_id);
    if (error) throw error;
    await setSegredo(sb, `senha:${body.estabelecimento_id}`, null);
    await sb.from("stone_tokens").delete().eq("estabelecimento_id", body.estabelecimento_id);
    return { ok: true, consent_id: consentId, id: body.estabelecimento_id };
  }
  if (affiliation) linha.stone_codes = [affiliation];
  const { data, error } = await sb.from("stone_estabelecimentos").insert(linha).select("id").single();
  if (error) throw error;
  return { ok: true, consent_id: consentId, id: data.id };
}

async function atualizarEstab(sb: SupabaseClient, body: Record<string, unknown>) {
  if (!body.id) throw new ErroStone("Estabelecimento não informado.", 400);
  const patch: Record<string, unknown> = {};
  if ("cliente_id" in body) patch.cliente_id = body.cliente_id || null;
  if (typeof body.nome === "string") patch.nome = body.nome.trim() || null;
  if (Array.isArray(body.stone_codes)) {
    const codes = [...new Set((body.stone_codes as unknown[]).map(soDigitos).filter(Boolean))];
    if (codes.some(c => c.length > 15)) throw new ErroStone("StoneCode inválido.", 400);
    patch.stone_codes = codes;
  }
  if ("payment_profile_id" in body) patch.payment_profile_id = String(body.payment_profile_id || "").trim() || null;
  if (Array.isArray(body.poi_types)) patch.poi_types = (body.poi_types as string[]).filter(p => POI_TYPES.includes(p));
  const { error } = await sb.from("stone_estabelecimentos").update(patch).eq("id", body.id);
  if (error) throw error;
  return { ok: true };
}

async function carregarEstab(sb: SupabaseClient, id: unknown) {
  if (!id) throw new ErroStone("Estabelecimento não informado.", 400);
  const { data, error } = await sb.from("stone_estabelecimentos").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new ErroStone("Estabelecimento não encontrado.", 404);
  return data;
}

function unidadesDo(estab: Record<string, unknown>): Unidade[] {
  const u: Unidade[] = ((estab.stone_codes as string[]) || []).map(sc => ({ identificador: sc, stoneCode: sc }));
  const ppid = estab.payment_profile_id as string | null;
  if (ppid) ((estab.poi_types as string[]) || []).forEach(p => u.push({ identificador: `${ppid}:${p}`, paymentProfileId: ppid, poiType: p }));
  return u;
}

// Dias entre a e b (inclusive), YYYY-MM-DD.
function diasEntre(a: string, b: string): string[] {
  const out: string[] = [];
  const d = new Date(`${a}T12:00:00Z`), fim = new Date(`${b}T12:00:00Z`);
  while (d <= fim) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

// O arquivo do dia D sai a partir das 05:00 (Brasília) de D+1.
function ultimoDiaDisponivel(): string {
  const hora = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(new Date()));
  return hojeBR(hora >= 5 ? -1 : -2);
}

async function baixar(sb: SupabaseClient, body: Record<string, unknown>, usuarioId: string | null) {
  const inicio = Date.now();
  const estab = await carregarEstab(sb, body.estabelecimento_id);
  const de = String(body.dataInicial || ""), ateReq = String(body.dataFinal || "");
  if (!ISO.test(de) || !ISO.test(ateReq) || de > ateReq) throw new ErroStone("Período inválido.", 400);
  const limite = ultimoDiaDisponivel();
  const ate = ateReq > limite ? limite : ateReq;
  if (de > ate) return { baixados: 0, pulados: 0, erros: [], pendente: false, aviso: `Os arquivos só ficam prontos às 05:00 do dia seguinte (último disponível: ${limite}).` };
  const dias = diasEntre(de, ate);
  if (dias.length > MAX_DIAS) throw new ErroStone(`Período máximo de ${MAX_DIAS} dias por vez.`, 400);
  const unidades = unidadesDo(estab);
  if (!unidades.length) throw new ErroStone("Cadastre ao menos um StoneCode (ou paymentProfileId + tipo de captura) neste estabelecimento.", 400);

  const cfg = await config(sb);
  const layout = cfg.layout || "2.2";

  // Já baixados com sucesso: pula (a Stone limita 7 pedidos/hora por StoneCode+dia).
  const jaTem = new Set<string>();
  if (!body.forcar) {
    const { data } = await sb.from("stone_arquivos").select("identificador, data_referencia")
      .in("identificador", unidades.map(u => u.identificador)).gte("data_referencia", de).lte("data_referencia", ate)
      .in("status", ["ok", "vazio"]);
    (data || []).forEach(a => jaTem.add(`${a.identificador}|${a.data_referencia}`));
  }

  let token = await obterToken(sb, estab);
  let baixados = 0, pulados = 0, transacoes = 0;
  const erros: { identificador: string; data: string; erro: string }[] = [];
  for (const u of unidades) {
    for (const dia of dias) {
      if (jaTem.has(`${u.identificador}|${dia}`)) { pulados++; continue; }
      if (Date.now() - inicio > ORCAMENTO_MS) {
        return { baixados, pulados, transacoes, erros, pendente: true, ultimoDisponivel: limite };
      }
      try {
        let conteudo: string;
        try { conteudo = await baixarExtrato(token, u, dia, layout); }
        catch (e) {
          if (e instanceof ErroStone && e.httpStatus === 401) { // token revogado/expirado antes da hora
            token = await obterToken(sb, estab, true);
            conteudo = await baixarExtrato(token, u, dia, layout);
          } else throw e;
        }
        const arq = parsearExtrato(conteudo);
        const g = await gravarArquivo(sb, { estabelecimentoId: estab.id, identificador: u.identificador, data: dia, layout, origem: "api", usuarioId, arq });
        baixados++; transacoes += g.transacoes;
      } catch (e) {
        const msg = (e as Error).message;
        const http = e instanceof ErroStone ? e.httpStatus ?? null : null;
        erros.push({ identificador: u.identificador, data: dia, erro: msg });
        // Registra a falha sem apagar um download bom anterior.
        const { data: ant } = await sb.from("stone_arquivos").select("id, status").eq("identificador", u.identificador).eq("data_referencia", dia).maybeSingle();
        if (!ant || ant.status === "erro") {
          await sb.from("stone_arquivos").upsert({
            estabelecimento_id: estab.id, identificador: u.identificador, data_referencia: dia, layout, origem: "api",
            status: "erro", http_status: http, erro: msg.slice(0, 500), baixado_em: new Date().toISOString(), baixado_por: usuarioId,
          }, { onConflict: "identificador,data_referencia" });
        }
        // Credencial/limite: não adianta insistir nos outros dias.
        if (http === 403 || http === 429) {
          return { baixados, pulados, transacoes, erros, pendente: false, interrompido: msg, ultimoDisponivel: limite };
        }
      }
    }
  }
  await sb.from("stone_estabelecimentos").update({ ultimo_download_em: new Date().toISOString() }).eq("id", estab.id);
  return { baixados, pulados, transacoes, erros, pendente: false, ultimoDisponivel: limite };
}

async function importarArquivo(sb: SupabaseClient, body: Record<string, unknown>, usuarioId: string | null) {
  const conteudo = String(body.conteudo || "");
  if (!conteudo) throw new ErroStone("Arquivo vazio.", 400);
  if (conteudo.length > 40_000_000) throw new ErroStone("Arquivo grande demais.", 400);
  const arq = parsearExtrato(conteudo);
  const h = arq.header as Record<string, unknown>;
  const identificador = soDigitos(h.StoneCode) || (h.PaymentProfileId ? `${h.PaymentProfileId}:${h.PoiType || ""}` : "");
  if (!identificador) throw new ErroStone("O cabeçalho do arquivo não traz o StoneCode.", 400);
  if (!arq.dataReferencia) throw new ErroStone("O cabeçalho do arquivo não traz a data de referência.", 400);

  // Liga ao estabelecimento informado ou ao que já tem esse StoneCode.
  let estabId = (body.estabelecimento_id as string) || null;
  if (!estabId) {
    const { data } = await sb.from("stone_estabelecimentos").select("id").contains("stone_codes", [identificador]).limit(1).maybeSingle();
    estabId = data?.id || null;
  }
  if (!estabId) throw new ErroStone(`Nenhum estabelecimento com o StoneCode ${identificador}. Cadastre-o (ou adicione o StoneCode) antes de importar.`, 400);
  const g = await gravarArquivo(sb, {
    estabelecimentoId: estabId, identificador, data: arq.dataReferencia,
    layout: String(h.LayoutVersion || ""), origem: "upload", usuarioId, arq,
  });
  return { ok: true, identificador, data: arq.dataReferencia, ...g };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  // SÓ admin N3 (o gateway já validou a assinatura do JWT).
  const claims = claimsDoToken(req);
  if (claims?.cci_tipo !== "admin" || Number(claims?.cci_nivel_admin) !== 3) {
    return json({ error: "Acesso restrito ao admin nível 3." }, 403);
  }
  const usuarioId = (claims?.cci_usuario_id as string) || null;

  try {
    const body = await req.json().catch(() => ({}));
    const sb = admin();
    switch (body.acao) {
      case "status":
        return json({ config: await config(sb), webhook_url: await urlWebhook(sb) });
      case "salvar_config":
        return json(await salvarConfig(sb, body));
      case "solicitar_consentimento":
        return json(await solicitarConsentimento(sb, body));
      case "atualizar_estabelecimento":
        return json(await atualizarEstab(sb, body));
      case "excluir_estabelecimento": {
        if (!body.id) return json({ error: "Estabelecimento não informado." }, 400);
        const { error } = await sb.from("stone_estabelecimentos").delete().eq("id", body.id);
        if (error) throw error;
        return json({ ok: true });
      }
      case "testar": {
        const estab = await carregarEstab(sb, body.estabelecimento_id);
        try {
          await obterToken(sb, estab, true);
          await sb.from("stone_config").update({ ultimo_teste_em: new Date().toISOString(), ultimo_teste_ok: true, ultimo_teste_msg: "Token gerado" }).eq("id", 1);
          return json({ ok: true });
        } catch (e) {
          await sb.from("stone_config").update({ ultimo_teste_em: new Date().toISOString(), ultimo_teste_ok: false, ultimo_teste_msg: (e as Error).message.slice(0, 500) }).eq("id", 1);
          throw e;
        }
      }
      case "baixar":
        return json(await baixar(sb, body, usuarioId));
      case "importar_arquivo":
        return json(await importarArquivo(sb, body, usuarioId));
      default:
        return json({ error: "Ação inválida." }, 400);
    }
  } catch (e) {
    const status = e instanceof ErroStone ? e.status : 500;
    console.error("[stone-conciliacao]", (e as Error).message);
    return json({ error: (e as Error).message }, status);
  }
});
