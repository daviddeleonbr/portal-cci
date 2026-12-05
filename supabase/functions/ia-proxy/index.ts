// ia-proxy — Fase 4a do plano de segurança
// ============================================================
// Faz a chamada à Anthropic SERVER-SIDE, injetando a chave lida de
// `configuracoes_ia` via service_role. Substitui o
// `anthropic-dangerous-direct-browser-access` (chave saía no bundle).
//
// Autorização: exige um usuário logado de verdade — o JWT precisa ter o
// claim `cci_tipo` (admin|cliente). O gateway (verify_jwt) já validou a
// ASSINATURA do token; aqui só rejeitamos quem chama com a anon key pura
// (sem cci_tipo), pra não deixar qualquer um queimar a chave paga.
//
// Body: { system, user, maxTokens?, modelo?, adaptiveThinking? }
//   ou (conversa, ex.: chat do Fluxo de Caixa):
//       { system, messages: [{role,content}], tools?: [ferramentas do cliente], ... }
// Resp: SSE da Anthropic repassado (o parse fica no cliente)
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { claimsVerificados } from "../_shared/auth-jwt.ts";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const MODEL_DEFAULT = "claude-opus-4-7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
// Modelos anteriores à geração 4.6 (claude-3*, *-4-0 … *-4-5, IDs datados
// claude-opus-4-2025…) não têm thinking adaptativo.
const SEM_THINKING_ADAPTATIVO = /^claude-(3[-.]|(opus|sonnet|haiku)-4-[0-5](-|$)|(opus|sonnet|haiku)-4-\d{8})/;
function aceitaThinkingAdaptativo(modelo: string): boolean {
  return !SEM_THINKING_ADAPTATIVO.test(String(modelo || ""));
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { ...CORS, "content-type": "application/json" },
  });
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  // Exige usuário logado (claim cci_tipo presente) — com a ASSINATURA do JWT
  // conferida aqui (não depende só do verify_jwt do gateway).
  const claims = await claimsVerificados(req);
  if (!claims?.cci_tipo) return json({ error: "Não autenticado." }, 401);

  try {
    const body = await req.json().catch(() => ({}));
    const { system, user, messages, tools, maxTokens, modelo, adaptiveThinking } = body;
    if (!user && !Array.isArray(messages)) return json({ error: "Payload sem 'user' ou 'messages'." }, 400);

    // Conversa: só user/assistant, e o 1º turno é do usuário.
    if (Array.isArray(messages)) {
      const ok = messages.length > 0 && messages.length <= 200
        && messages.every(m => m && (m.role === "user" || m.role === "assistant") && m.content != null)
        && messages[0].role === "user";
      if (!ok) return json({ error: "'messages' inválido." }, 400);
    }
    // Só ferramentas do CLIENTE (executadas no navegador). Ferramentas de
    // servidor (web_search, code_execution…) ficam de fora — não deixamos o
    // navegador ligar recursos pagos/externos pela nossa chave.
    if (tools != null) {
      const ok = Array.isArray(tools) && tools.length <= 16 && tools.every(t =>
        t && typeof t.name === "string" && typeof t.description === "string"
        && t.input_schema && typeof t.input_schema === "object" && (t.type == null || t.type === "custom"));
      if (!ok) return json({ error: "'tools' inválido." }, 400);
    }

    // Config admin (chave + defaults) via service_role.
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: cfg, error: errCfg } = await supabase
      .from("configuracoes_ia").select("*").eq("id", 1).maybeSingle();
    if (errCfg) return json({ error: "Falha ao carregar configuração de IA." }, 500);
    const apiKey = cfg?.api_key;
    if (!apiKey) return json({ error: { message: "Chave de API não configurada" } }, 400);
    if (cfg?.ativo === false) return json({ error: { message: "IA desativada pelo administrador." } }, 403);

    // Parâmetros de custo são decididos AQUI, não pelo navegador (antes
    // modelo/maxTokens vinham do body sem teto — qualquer cliente logado podia
    // pedir o modelo mais caro com max_tokens enorme na chave da CCI):
    //  - modelo: o da config admin. Override do body só pra ADMIN (nenhuma tela
    //    de cliente manda modelo — iaSharedHelpers usa sempre a config).
    //  - max_tokens: o do body é limitado ao teto (config admin ou 32k, o que
    //    for maior — 32k é o que o chat do Fluxo de Caixa pede).
    //  - adaptive thinking: o body só pode DESLIGAR (mais barato), nunca ligar
    //    se o admin desligou.
    const ehAdmin = claims.cci_tipo === "admin";
    const cfgMax = Number(cfg?.max_tokens) || 20000;
    const tetoMax = Math.max(cfgMax, 32000);
    const pedidoMax = Number(maxTokens);
    const modeloBody = typeof modelo === "string" && /^claude-[a-z0-9.-]+$/i.test(modelo) ? modelo : null;
    const finalModel = (ehAdmin && modeloBody) || cfg?.modelo || MODEL_DEFAULT;
    const finalMax = Math.min(pedidoMax > 0 ? Math.floor(pedidoMax) : cfgMax, tetoMax);
    const finalThink = (cfg?.adaptive_thinking !== false) && adaptiveThinking !== false;

    // system: string ou array de blocos; cache_control no último bloco.
    let blocks = Array.isArray(system) ? [...system] : [{ type: "text", text: String(system ?? "") }];
    if (blocks.length > 0) {
      blocks[blocks.length - 1] = { ...blocks[blocks.length - 1], cache_control: { type: "ephemeral" } };
    }

    const anthropicBody: Record<string, unknown> = {
      model: finalModel,
      max_tokens: finalMax,
      system: blocks,
      messages: Array.isArray(messages) ? messages : [{ role: "user", content: user }],
    };
    // `thinking: adaptive` só existe a partir da geração 4.6 (Opus/Sonnet 4.6+,
    // toda a 5.x, Haiku 5.5). Haiku 4.5 e anteriores só aceitam budget_tokens e
    // devolviam 400 com adaptive — nesses o pedido vai sem thinking.
    if (finalThink && aceitaThinkingAdaptativo(finalModel)) anthropicBody.thinking = { type: "adaptive" };
    if (Array.isArray(tools) && tools.length) {
      anthropicBody.tools = tools;
      anthropicBody.tool_choice = { type: "auto" };
    }
    // Conversa: auto-cache do histórico (o system já tem o breakpoint dele),
    // pra cada turno novo não pagar de novo o histórico inteiro.
    if (Array.isArray(messages)) anthropicBody.cache_control = { type: "ephemeral" };

    // stream:true → a Anthropic manda SSE contínuo (deltas + ping), o que
    // mantém a conexão viva e evita o idle timeout (150s) da Edge Function
    // em respostas longas (adaptive thinking + max_tokens alto).
    const res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({ ...anthropicBody, stream: true }),
    });

    // Erro (ex.: chave inválida, sem crédito) NÃO vem em stream — repassa
    // o status/corpo pro cliente mapear os códigos.
    if (!res.ok) {
      const errText = await res.text();
      return new Response(errText, {
        status: res.status,
        headers: { ...CORS, "content-type": "application/json" },
      });
    }

    // Repassa o SSE da Anthropic direto pro navegador.
    return new Response(res.body, {
      headers: { ...CORS, "content-type": "text/event-stream", "cache-control": "no-cache" },
    });
  } catch (e) {
    console.error("[ia-proxy] erro:", e);
    return json({ error: { message: "Erro interno no proxy de IA." } }, 500);
  }
});
