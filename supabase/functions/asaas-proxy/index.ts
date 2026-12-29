// asaas-proxy — chamadas ao Asaas (NFS-e da CCI) pelo servidor.
// ============================================================
// O Asaas INVALIDA a chave usada a partir de um navegador (29/12/2026: duas
// chaves perdidas). Por isso a tela de Notas Fiscais fala com esta função, que:
//   - autoriza SÓ admin com a permissão 'fiscal' (ou N3);
//   - lê a chave em configuracoes_asaas com service_role e nunca a devolve;
//   - só repassa as rotas de _shared/asaasRotas.js.
//
// Body: { metodo, caminho, query?, corpo?, config_id?, ambiente?, api_key? }
//   config_id          → usa a chave e o ambiente salvos nessa configuração;
//   ambiente + api_key → chave digitada e ainda não salva (testar/consultar serviços).
// Resp: { dados } | { error }. Erro do Asaas volta como 422: um 401 dele não é
// sessão expirada do portal.
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { CORS, json, claimsVerificados } from "../_shared/auth-jwt.ts";
import { rotaPermitida, urlAsaas } from "../_shared/asaasRotas.js";

const PERMISSAO = "fiscal";
const TEMPO_MAX_MS = 60_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const claims = await claimsVerificados(req);
  const perms = Array.isArray(claims?.cci_permissoes) ? claims!.cci_permissoes as string[] : [];
  const n3 = Number(claims?.cci_nivel_admin) === 3;
  if (claims?.cci_tipo !== "admin" || !(n3 || perms.includes(PERMISSAO))) {
    return json({ error: "Sem permissão para Notas Fiscais." }, 403);
  }

  const { metodo, caminho, query, corpo, config_id, ambiente, api_key } = await req.json().catch(() => ({}));
  const rota = rotaPermitida(metodo, caminho);
  if (!rota) return json({ error: "Operação do Asaas não permitida." }, 400);

  let chave = "";
  let amb = "";
  if (api_key) {
    if (!rota.aceitaChaveDigitada) return json({ error: "Salve a chave antes de usar esta operação." }, 400);
    chave = String(api_key).trim();
    amb = ambiente === "producao" ? "producao" : "sandbox";
  } else {
    if (!config_id) return json({ error: "Configuração do Asaas não informada." }, 400);
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data, error } = await sb.from("configuracoes_asaas").select("api_key, ambiente").eq("id", config_id).maybeSingle();
    if (error) return json({ error: "Falha ao ler a configuração do Asaas." }, 500);
    if (!data?.api_key) return json({ error: "Chave do Asaas não configurada." }, 400);
    chave = data.api_key.trim();
    amb = data.ambiente;
  }

  try {
    const res = await fetch(urlAsaas(amb, caminho, query), {
      method: metodo,
      headers: { "Content-Type": "application/json", access_token: chave },
      body: metodo === "GET" || corpo == null ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(TEMPO_MAX_MS),
    });
    const texto = await res.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : null; } catch { /* resposta não-JSON */ }
    if (!res.ok) {
      const msg = dados?.errors?.[0]?.description || dados?.message || `O Asaas respondeu HTTP ${res.status}.`;
      console.error(`[asaas-proxy] ${metodo} ${caminho}: HTTP ${res.status}`, dados?.errors?.[0]?.code || "");
      return json({ error: msg }, 422);
    }
    return json({ dados });
  } catch (e) {
    // Numa criação, o Asaas pode ter recebido o pedido mesmo sem responder a tempo.
    console.error(`[asaas-proxy] ${metodo} ${caminho}:`, (e as Error).name);
    return json({ error: metodo === "GET"
      ? "O Asaas não respondeu. Tente de novo."
      : "O Asaas não respondeu a tempo. Sincronize e confira se a operação foi feita antes de repetir." }, 504);
  }
});
