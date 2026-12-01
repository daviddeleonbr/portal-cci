import { createClient } from '@supabase/supabase-js';
import { getAccessTokenAtivo, renovarTokenAtivo } from './authToken';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    'Supabase credentials not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env'
  );
}

export const MSG_SESSAO_EXPIRADA = 'Sua sessão expirou. Saia e entre novamente para continuar.';
const RE_JWT_INVALIDO = /jwt expired|invalid jwt|jwt.*(expirad|invalid)|PGRST30[13]/i;

// Se o servidor recusar o token ("JWT expired" — ex.: aba aberta por muito
// tempo, PC hibernado), renova o token e repete a request 1x. Se mesmo assim
// não der (refresh também venceu), devolve o erro com uma mensagem que o
// usuário entende, no lugar do "JWT expired" cru que as telas exibem.
async function fetchComSessao(input, init = {}) {
  const res = await fetch(input, init);
  if (res.status !== 401) return res;
  const corpo = await res.clone().text().catch(() => '');
  if (!RE_JWT_INVALIDO.test(corpo)) return res;

  const novo = await renovarTokenAtivo().catch(() => null);
  if (novo) {
    const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
    headers.set('Authorization', `Bearer ${novo}`);
    const repetida = await fetch(input, { ...init, headers });
    if (repetida.status !== 401) return repetida;
  }
  return new Response(
    JSON.stringify({ code: 'PGRST301', message: MSG_SESSAO_EXPIRADA, msg: MSG_SESSAO_EXPIRADA, error: MSG_SESSAO_EXPIRADA }),
    { status: 401, headers: { 'content-type': 'application/json' } },
  );
}

// `accessToken` (supabase-js v2) injeta o JWT da sessão ativa em cada
// request e desliga o GoTrue interno — usamos auth custom (Edge Function
// auth-login + JWT próprio). Sem sessão, getAccessTokenAtivo devolve a ANON
// key, mantendo o comportamento anon de hoje. Ver lib/authToken.js.
export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-key',
  {
    global: { fetch: fetchComSessao },
    accessToken: async () => {
      try {
        return await getAccessTokenAtivo();
      } catch {
        return supabaseAnonKey || 'placeholder-key';
      }
    },
  }
);
