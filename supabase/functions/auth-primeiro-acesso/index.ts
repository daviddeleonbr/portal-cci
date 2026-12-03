// auth-primeiro-acesso — define a senha no primeiro acesso, server-side.
// ============================================================
// Move o "primeiro acesso" (usuário cadastrado sem senha) para o servidor,
// para que `cci_usuarios_sistema` possa ser travada contra a anon key.
// Roda PRÉ-LOGIN → deployar com --no-verify-jwt.
//
// Primeiro acesso = senha_hash IS NULL (usuário importado sem senha).
// Body: { action: 'verificar'|'definir', email, novaSenha? }
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { ...CORS, "content-type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    const { action, email, novaSenha } = await req.json().catch(() => ({}));
    const emailNorm = String(email || "").trim().toLowerCase();

    if (action === "verificar") {
      if (!emailNorm) return json({ primeiroAcesso: false });
      const { data } = await supabase
        .from("cci_usuarios_sistema")
        .select("id, senha_hash, tipo, status")
        .eq("email", emailNorm)
        .maybeSingle();
      const primeiroAcesso = !!data
        && data.tipo === "cliente"
        && data.status === "ativo"
        && (data.senha_hash === null || data.senha_hash === "");
      return json({ primeiroAcesso });
    }

    // "definir" foi desativado em 03/12/2026: deixava qualquer pessoa que
    // soubesse o e-mail de um cliente sem senha definir a senha dele. O
    // primeiro acesso agora é por link enviado ao e-mail (auth-reset,
    // action "solicitar" com primeiroAcesso: true).
    if (action === "definir") {
      return json({ ok: false, error: "Use o link enviado para o seu e-mail para criar a senha." }, 410);
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    console.error("[auth-primeiro-acesso] erro:", e);
    return json({ error: "Erro interno." }, 500);
  }
});
