// ============================================================
// userImportService — fluxo de "primeiro acesso" (usuários
// cadastrados sem senha → criar senha no primeiro login).
//
// A verificação roda na Edge Function
// `auth-primeiro-acesso` (service_role) — o navegador não lê/escreve
// `cci_usuarios_sistema` direto. Primeiro acesso = senha_hash IS NULL.
// ============================================================

const URL = import.meta.env.VITE_SUPABASE_URL;
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY;

async function chamar(action, payload = {}) {
  let res;
  try {
    res = await fetch(`${URL}/functions/v1/auth-primeiro-acesso`, {
      method: 'POST',
      headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'content-type': 'application/json' },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch {
    throw new Error('Falha de conexão. Tente novamente.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok && data?.error) throw new Error(data.error);
  return data;
}

// Verifica se o e-mail pertence a um cliente ativo que ainda NÃO definiu
// senha. Usado em /cliente/login para redirecionar. Best-effort (false em erro).
export async function verificarPrimeiroAcesso(email) {
  const emailNorm = (email || '').trim().toLowerCase();
  if (!emailNorm) return false;
  try {
    const data = await chamar('verificar', { email: emailNorm });
    return !!data.primeiroAcesso;
  } catch {
    return false;
  }
}

// A senha do primeiro acesso não é mais definida aqui: o cliente recebe um link
// por e-mail (authResetService.solicitarPrimeiroAcesso) e cria a senha na tela
// de /redefinir-senha. Assim só quem tem acesso à caixa de e-mail cria a senha.
