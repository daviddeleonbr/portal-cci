// _shared/autorizar-servidor.ts
// ============================================================
// Autorização "só servidor ou admin" para Edge Functions que mexem em dados de
// todas as redes (sync Webposto, emissão de NF agendada). Antes elas aceitavam
// qualquer chamador que passasse pelo gateway — até a anon key do bundle.
//
// Aceita:
//   - a própria SUPABASE_SERVICE_ROLE_KEY (cron via vault, batch → worker
//     via pg_net em cci_webposto_dispara_worker);
//   - JWT com role = service_role;
//   - JWT do app com cci_tipo = 'admin' (tela de Sincronia Webposto).
// A assinatura do JWT é conferida aqui (APP_JWT_SECRET = segredo do projeto),
// então não depende de a função estar com verify_jwt ligado.
// ============================================================
import { verificarAccessToken } from "./auth-jwt.ts";

export async function ehServidorOuAdmin(req: Request): Promise<boolean> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return false;

  const chaveServidor = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (chaveServidor && token === chaveServidor) return true;

  try {
    const claims = await verificarAccessToken(token);
    return claims?.role === "service_role" || claims?.cci_tipo === "admin";
  } catch {
    return false; // assinatura inválida, expirado ou não-JWT
  }
}
