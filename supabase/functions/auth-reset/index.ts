// auth-reset — fluxo "esqueci a senha" server-side (Lote H / achado #2)
// ============================================================
// Move a geração/validação/consumo do token de reset para o servidor, para
// que `password_reset_tokens` e `cci_usuarios_sistema` possam ser travados
// contra a anon key. Roda PRÉ-LOGIN → deployar com --no-verify-jwt.
//
// Body: { action: 'solicitar'|'validar'|'redefinir', email?, token?, novaSenha?,
//         primeiroAcesso? }
//
// Segurança (03/12/2026):
//   - o token NUNCA volta na resposta (antes, se o e-mail falhasse, a função
//     devolvia o token a quem pediu — bastava saber o e-mail de alguém, admin
//     inclusive, para tomar a conta). Só o dono da caixa de e-mail recebe o link.
//   - `primeiroAcesso: true` = link "crie sua senha" para cliente ativo ainda
//     sem senha (substitui o antigo auth-primeiro-acesso/definir, que deixava
//     qualquer um que soubesse o e-mail definir a senha).
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sha256Hex } from "../_shared/auth-jwt.ts";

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

const TTL_HORAS = 1;
function gerarToken(): string {
  return crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
}
function usuarioValido(u: { status?: string; tipo?: string } | null): boolean {
  return !!u && u.status !== "inativo" && (u.tipo === "cliente" || u.tipo === "admin");
}

const TTL_HORAS_PRIMEIRO_ACESSO = 48;

// Textos do e-mail: redefinição (padrão) ou primeiro acesso.
function textosEmail(primeiro: boolean) {
  return primeiro
    ? {
        assunto: "Crie sua senha — Portal CCI",
        titulo: "Bem-vindo ao Portal CCI",
        p1: "Seu acesso ao Portal CCI foi criado. Falta só definir a sua senha.",
        p2: `Clique no botão abaixo para criar a senha. O link é válido por <strong>${TTL_HORAS_PRIMEIRO_ACESSO} horas</strong>.`,
        botao: "Criar minha senha",
        rodape: "Se você não esperava este e-mail, ignore-o — nenhuma senha será criada.",
        texto: (link: string) => `Seu acesso ao Portal CCI foi criado. Para criar sua senha, abra o link abaixo (válido por ${TTL_HORAS_PRIMEIRO_ACESSO} horas):\n${link}\n\nSe você não esperava este e-mail, ignore-o.`,
      }
    : {
        assunto: "Redefinição de senha — Portal CCI",
        titulo: "Redefinição de senha",
        p1: "Recebemos um pedido para redefinir a senha da sua conta no Portal CCI.",
        p2: "Clique no botão abaixo para escolher uma nova senha. O link é válido por <strong>1 hora</strong>.",
        botao: "Redefinir senha",
        rodape: "Se você não solicitou esta redefinição, ignore este e-mail — sua senha continua a mesma.",
        texto: (link: string) => `Recebemos um pedido para redefinir sua senha no Portal CCI.\n\nAbra o link abaixo (válido por 1 hora):\n${link}\n\nSe você não solicitou, ignore este e-mail.`,
      };
}

function htmlEmailReset(link: string, logoUrl: string, primeiro = false): string {
  const tx = textosEmail(primeiro);
  // Geist via Google Fonts (renderiza em clientes que suportam webfont — Apple
  // Mail/iOS; Gmail/Outlook caem no stack de sistema). Estilos inline por e-mail.
  const fonte = "'Geist',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  return `<!doctype html><html><head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>@import url('https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&display=swap');</style>
</head>
<body style="margin:0;background:#f1f5f9;padding:24px;font-family:${fonte};color:#0f172a">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0">
      <tr><td style="padding:22px 24px 14px;border-bottom:1px solid #f1f5f9">
        <img src="${logoUrl}" alt="CCI" height="34" style="height:34px;width:auto;display:block;border:0;outline:none;text-decoration:none">
      </td></tr>
      <tr><td style="padding:24px;font-family:${fonte}">
        <h1 style="margin:0 0 12px;font-size:17px;font-weight:600;color:#0f172a;font-family:${fonte}">${tx.titulo}</h1>
        <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155">${tx.p1}</p>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#334155">${tx.p2}</p>
        <p style="margin:0 0 20px"><a href="${link}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-size:14px;font-weight:600;font-family:${fonte}">${tx.botao}</a></p>
        <p style="margin:0 0 6px;font-size:12px;color:#64748b">Se o botão não funcionar, copie e cole este endereço no navegador:</p>
        <p style="margin:0 0 20px;font-size:12px;color:#0f766e;word-break:break-all">${link}</p>
        <p style="margin:0;font-size:12px;color:#94a3b8;line-height:1.6">${tx.rodape}</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
}

// Base do link do e-mail por origem do pedido. O PWA de terceirização roda em
// outro host e tem a mesma rota /redefinir-senha — sem isso, quem pede reset no
// app recebe um link do portal web.
//
// A base NUNCA vem do body: aceitar uma URL do cliente seria account takeover
// (bastaria pedir reset do e-mail da vítima apontando o link, com token válido,
// para um host do atacante). O cliente só escolhe entre origens conhecidas e a
// URL de cada uma vem do ambiente.
type Origem = "web" | "pwa";

function baseWeb(): string {
  return (Deno.env.get("APP_BASE_URL") || "https://www.cci.app.br").replace(/\/+$/, "");
}

function baseDaOrigem(origem: Origem): string {
  if (origem !== "pwa") return baseWeb();
  // Sem PWA_BASE_URL configurada, cai no portal web (o token vale nos dois).
  return (Deno.env.get("PWA_BASE_URL") || baseWeb()).replace(/\/+$/, "");
}

// Envia o link por e-mail (Resend). Retorna true só se enviou. Sem
// RESEND_API_KEY ou com falha => false (e o link NÃO é devolvido a ninguém).
async function enviarEmailReset(email: string, token: string, origem: Origem, primeiro = false): Promise<boolean> {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) { console.error("[auth-reset] RESEND_API_KEY ausente — e-mail não enviado"); return false; }
  const tx = textosEmail(primeiro);
  const base = baseDaOrigem(origem);
  const from = Deno.env.get("RESET_EMAIL_FROM") || "CCI <nao-responda@cci.app.br>";
  const link = `${base}/redefinir-senha?token=${token}`;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        from,
        to: [email],
        subject: tx.assunto,
        // Logo sempre do portal web: é o host que serve esse asset (o PWA não).
        html: htmlEmailReset(link, `${baseWeb()}/logo-cci-landing.png`, primeiro),
        text: tx.texto(link),
      }),
    });
    if (!r.ok) { console.error("[auth-reset] Resend falhou:", r.status, await r.text().catch(() => "")); return false; }
    return true;
  } catch (e) {
    console.error("[auth-reset] erro ao enviar e-mail:", e);
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    const { action, email, token, novaSenha, origem, primeiroAcesso } = await req.json().catch(() => ({}));
    // Qualquer valor fora de 'pwa' cai no portal web (default).
    const origemLink: Origem = origem === "pwa" ? "pwa" : "web";

    if (action === "solicitar") {
      const primeiro = primeiroAcesso === true;
      const emailNorm = String(email || "").trim().toLowerCase();
      if (!emailNorm) return json({ ok: false, motivo: "email_vazio" });
      // Resposta "genérica" do reset normal: igual exista ou não o e-mail (a UI
      // já diz "se este e-mail existir, enviamos um link"). Antes devolvia
      // motivo=usuario_invalido e dava pra enumerar contas.
      const respostaGenerica = () => json({ ok: true, enviado: true });
      // ilike = comparação sem caixa, mas %, _ (e * no PostgREST) são CURINGAS:
      // "a%" casava com qualquer e-mail começando com "a" (extração letra a
      // letra) e "%" disparava reset pra um usuário real. Recusa % * \ (não
      // aparecem em e-mail real) e escapa _ (aparece) → match exato.
      if (emailNorm.length > 254 || /[%*\\]/.test(emailNorm) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) {
        return primeiro ? json({ ok: false, motivo: "nao_elegivel" }) : respostaGenerica();
      }
      const emailPadrao = emailNorm.replace(/_/g, "\\_");
      const { data: usuario } = await supabase
        .from("cci_usuarios_sistema")
        .select("id, email, tipo, status, senha_hash")
        .ilike("email", emailPadrao)
        .limit(1)
        .maybeSingle();
      // Defesa extra: o e-mail achado tem que ser EXATAMENTE o pedido.
      if (!usuarioValido(usuario) || String(usuario!.email || "").trim().toLowerCase() !== emailNorm) {
        return primeiro ? json({ ok: false, motivo: "nao_elegivel" }) : respostaGenerica();
      }
      // Primeiro acesso: só cliente ativo que ainda não tem senha. Quem já tem
      // senha usa o "Esqueceu a senha?" normal.
      if (primeiro) {
        const semSenha = !usuario!.senha_hash;
        if (usuario!.tipo !== "cliente" || usuario!.status !== "ativo" || !semSenha) {
          return json({ ok: false, motivo: "nao_elegivel" });
        }
      }
      // Anti-spam: no máx. 1 link por usuário a cada 2 min (e 5 por hora). Fora
      // disso responde igual a um envio normal, sem gerar token nem e-mail.
      const desde1h = new Date(Date.now() - 3600 * 1000).toISOString();
      const { data: recentes } = await supabase
        .from("password_reset_tokens")
        .select("created_at")
        .eq("usuario_id", usuario!.id)
        .gte("created_at", desde1h)
        .order("created_at", { ascending: false })
        .limit(5);
      const ultimo = recentes?.[0]?.created_at ? new Date(recentes[0].created_at).getTime() : 0;
      if ((recentes?.length || 0) >= 5 || Date.now() - ultimo < 2 * 60 * 1000) {
        return json({ ok: true, enviado: true });
      }

      const tok = gerarToken();
      const ttl = primeiro ? TTL_HORAS_PRIMEIRO_ACESSO : TTL_HORAS;
      const expiresAt = new Date(Date.now() + ttl * 3600 * 1000).toISOString();
      const { error } = await supabase
        .from("password_reset_tokens")
        // Guarda só o hash: quem ler a tabela não consegue usar o link. O token
        // em claro vai apenas no e-mail.
        .insert({ token: await sha256Hex(tok), usuario_id: usuario!.id, expires_at: expiresAt });
      if (error) return json({ ok: false, motivo: "erro" }, 500);
      const enviado = await enviarEmailReset(usuario!.email, tok, origemLink, primeiro);
      // Nunca devolve o token — nem quando o e-mail falha.
      return json(enviado ? { ok: true, enviado: true } : { ok: false, enviado: false, motivo: "envio_falhou" });
    }

    if (action === "validar") {
      if (!token) return json({ ok: false, motivo: "token_vazio" });
      const { data } = await supabase
        .from("password_reset_tokens")
        .select("id, usuario_id, expires_at, consumed_at, cci_usuarios_sistema(id, nome, email, tipo, status)")
        .eq("token", await sha256Hex(String(token)))
        .maybeSingle();
      if (!data) return json({ ok: false, motivo: "nao_encontrado" });
      if (data.consumed_at) return json({ ok: false, motivo: "ja_usado" });
      if (new Date(data.expires_at).getTime() < Date.now()) return json({ ok: false, motivo: "expirado" });
      const usuario = data.cci_usuarios_sistema;
      if (!usuarioValido(usuario)) return json({ ok: false, motivo: "usuario_invalido" });
      return json({ ok: true, usuario, token_id: data.id });
    }

    if (action === "redefinir") {
      if (!novaSenha || String(novaSenha).length < 6) {
        return json({ ok: false, error: "A senha precisa ter pelo menos 6 caracteres." }, 400);
      }
      const { data } = await supabase
        .from("password_reset_tokens")
        .select("id, expires_at, consumed_at, cci_usuarios_sistema(id, nome, email, tipo, status)")
        .eq("token", await sha256Hex(String(token)))
        .maybeSingle();
      if (!data || data.consumed_at || new Date(data.expires_at).getTime() < Date.now()) {
        return json({ ok: false, motivo: "invalido" }, 400);
      }
      const usuario = data.cci_usuarios_sistema as { id: string; status?: string } | null;
      if (!usuarioValido(usuario)) return json({ ok: false, motivo: "usuario_invalido" }, 400);
      // Consome o token ANTES (condicional): dois cliques/abas com o mesmo link
      // não redefinem duas vezes.
      const { data: consumido } = await supabase.from("password_reset_tokens")
        .update({ consumed_at: new Date().toISOString() })
        .eq("id", data.id).is("consumed_at", null).select("id");
      if (!consumido || consumido.length === 0) return json({ ok: false, motivo: "ja_usado" }, 400);
      // Antes o erro daqui era ignorado e a resposta era ok:true mesmo sem trocar a senha.
      const { error: errSenha } = await supabase.rpc("cci_definir_senha", { p_usuario_id: usuario!.id, p_senha: novaSenha });
      if (errSenha) {
        console.error("[auth-reset] cci_definir_senha falhou:", errSenha.message);
        return json({ ok: false, error: "Não foi possível salvar a nova senha. Solicite um novo link." }, 500);
      }
      // Senha trocada → encerra as sessões abertas (refresh tokens de 30 dias).
      // Quem tinha a senha antiga (ou roubou uma sessão) perde o acesso.
      await supabase.from("cci_refresh_tokens")
        .update({ revoked_at: new Date().toISOString() })
        .eq("usuario_id", usuario!.id).is("revoked_at", null);
      return json({ ok: true, usuario });
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    console.error("[auth-reset] erro:", e);
    return json({ error: "Erro interno." }, 500);
  }
});
