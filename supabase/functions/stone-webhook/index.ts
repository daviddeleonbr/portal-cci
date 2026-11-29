// stone-webhook — recebe da Stone os eventos de consentimento do lojista.
// ============================================================
// PÚBLICA (a Stone não manda JWT): deploy com --no-verify-jwt.
//   npx supabase functions deploy stone-webhook --no-verify-jwt
//
// A Stone não assina o webhook, então a URL cadastrada no pedido de consentimento
// leva um token secreto (?t=...) gerado pela CCI e guardado no Vault; sem ele → 401.
// Statuses: pending | accepted (username + password cifrada) | denied | revoked | active.
// A senha é guardada CIFRADA (como veio) no Vault; só é aberta na hora do token.
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import { decriptarSenha, getSegredo, setSegredo } from "../_shared/stone.ts";

const resp = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const STATUS = new Set(["pending", "accepted", "denied", "revoked", "active"]);

function mesmoToken(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ error: "Método não permitido." }, 405);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const recebido = new URL(req.url).searchParams.get("t") || "";
  const esperado = await getSegredo(sb, "webhook_token").catch(() => null);
  if (!esperado || !recebido || !mesmoToken(recebido, esperado)) return resp({ error: "Não autorizado." }, 401);

  let ev: Record<string, unknown>;
  try { ev = await req.json(); } catch { return resp({ error: "JSON inválido." }, 400); }

  const status = String(ev.status || "").toLowerCase();
  const consentId = ev.consent_id ? String(ev.consent_id) : "";
  if (!consentId || !STATUS.has(status)) return resp({ error: "Evento sem consent_id/status válido." }, 400);

  // Nunca grava a senha no histórico do evento.
  const { password, ...semSenha } = ev;

  try {
    let { data: estab } = await sb.from("stone_estabelecimentos")
      .select("id, status, documento, username").eq("consent_id", consentId).maybeSingle();

    // Pedido feito fora do portal (ou perdido): cria pelo documento do evento.
    if (!estab) {
      const doc = String(ev.document || "").replace(/\D/g, "");
      if (!/^\d{11,14}$/.test(doc)) {
        console.warn("[stone-webhook] consent_id desconhecido e sem documento:", consentId);
        return resp({ ok: true, ignorado: true });
      }
      const { data: novo, error } = await sb.from("stone_estabelecimentos")
        .insert({ documento: doc, consent_id: consentId, status, solicitado_em: ev.created_at || new Date().toISOString() })
        .select("id, status, documento, username").single();
      if (error) throw error;
      estab = novo;
    }

    const patch: Record<string, unknown> = {
      status,
      consent_user_id: ev.consent_user_id ?? undefined,
      ultimo_evento: semSenha,
      ultimo_evento_em: new Date().toISOString(),
      erro: null,
    };
    if (ev.username) patch.username = String(ev.username);
    if (ev.accepted_at) patch.aceito_em = ev.accepted_at;
    if (ev.activated_at) patch.ativado_em = ev.activated_at;
    if (ev.deactivated_at) patch.desativado_em = ev.deactivated_at;

    if (status === "accepted" && password && ev.username) {
      await setSegredo(sb, `senha:${estab!.id}`, String(password));
      patch.tem_senha = true;
      // Confere já se dá p/ abrir a senha com o Client ID atual (erro visível na tela).
      const { data: cfg } = await sb.from("stone_config").select("client_id").eq("id", 1).maybeSingle();
      if (cfg?.client_id) {
        try { decriptarSenha(String(password), cfg.client_id, String(ev.username)); }
        catch { patch.erro = "Senha recebida, mas não abriu com o Client ID configurado."; }
      }
      await sb.from("stone_tokens").delete().eq("estabelecimento_id", estab!.id);
    }
    if (status === "denied" || status === "revoked") {
      await setSegredo(sb, `senha:${estab!.id}`, null);
      await sb.from("stone_tokens").delete().eq("estabelecimento_id", estab!.id);
      patch.tem_senha = false;
    }
    // "active" chega depois de "accepted" — não rebaixa um consentimento já ativo
    // se um "pending" atrasado chegar fora de ordem.
    if (status === "pending" && ["accepted", "active"].includes(estab!.status)) delete patch.status;

    Object.keys(patch).forEach(k => patch[k] === undefined && delete patch[k]);
    const { error } = await sb.from("stone_estabelecimentos").update(patch).eq("id", estab!.id);
    if (error) throw error;
    return resp({ ok: true });
  } catch (e) {
    console.error("[stone-webhook]", (e as Error).message);
    return resp({ error: "Falha ao processar o evento." }, 500);
  }
});
