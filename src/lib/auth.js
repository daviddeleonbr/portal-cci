import { supabase } from './supabase';
import { setItemResiliente } from './storageSafe';
import { expandirSessaoAdmin } from '../services/usuariosSistemaService';
import { removerAoSair as removerPushAoSair } from '../services/pushService';
import { forcarRenovacao } from './authToken';
import { limparFluxoCache } from '../services/fluxoCaixaCacheService';
import { limparTodos as limparCacheV3 } from '../services/webpostoCacheV3';
import { limparCache as limparCacheQuality } from '../services/qualityApiService';

// Chaves de sessao no localStorage (portais independentes)
const ADMIN_KEY = 'cci_session_admin';
const CLIENTE_KEY = 'cci_session_cliente';

// ==================== Sessao ====================

export function getAdminSession() {
  try {
    const raw = localStorage.getItem(ADMIN_KEY);
    // Admin N3 = todas as permissões de admin (ver expandirSessaoAdmin).
    return raw ? expandirSessaoAdmin(JSON.parse(raw)) : null;
  } catch { return null; }
}

export function getClienteSession() {
  try {
    const raw = localStorage.getItem(CLIENTE_KEY);
    return raw ? limparSegredosSessao(JSON.parse(raw)) : null;
  } catch { return null; }
}

// Sessões gravadas antes da correção do auth-login traziam a chave da API
// Quality (chaveApi.chave/url_base) e as credenciais do banco Autosystem
// (asRede.conexao_*_enc). Apaga do navegador na primeira leitura.
function limparSegredosSessao(sessao) {
  if (!sessao) return sessao;
  let sujo = false;
  const limpo = { ...sessao };
  if (limpo.chaveApi && ('chave' in limpo.chaveApi || 'url_base' in limpo.chaveApi)) {
    const { chave: _c, url_base: _u, ...resto } = limpo.chaveApi;
    limpo.chaveApi = resto; sujo = true;
  }
  if (limpo.asRede && Object.keys(limpo.asRede).some(k => k.startsWith('conexao_'))) {
    limpo.asRede = Object.fromEntries(Object.entries(limpo.asRede).filter(([k]) => !k.startsWith('conexao_')));
    sujo = true;
  }
  if (sujo) { try { localStorage.setItem(CLIENTE_KEY, JSON.stringify(limpo)); } catch { /* noop */ } }
  return limpo;
}

function setAdminSession(session) {
  setItemResiliente(ADMIN_KEY, JSON.stringify(session));
  emitSessionChange();
}

function setClienteSession(session) {
  setItemResiliente(CLIENTE_KEY, JSON.stringify(session));
  emitSessionChange();
}

export function logoutAdmin() {
  // para de receber push neste aparelho (antes de perder o id do usuário)
  try { removerPushAoSair(getAdminSession()?.usuario?.id); } catch { /* noop */ }
  localStorage.removeItem(ADMIN_KEY);
  limparFluxoCache(); // dados do Fluxo de Caixa salvos neste aparelho
  emitSessionChange();
}

// Apaga TODOS os dados de cliente guardados neste aparelho: cache v3 das
// páginas Webposto (RAM + IndexedDB — antes ficava pra trás e o próximo
// usuário da mesma rede via dados de empresas que não pode ver), cache da
// Quality (memória + catálogos q3_ no localStorage) e as chaves legadas.
// Chamado no logout, na entrada/saída do modo demo e no login do cliente
// (cobre quem fechou o navegador sem sair).
function limparCachesCliente() {
  limparCacheV3().catch(() => { /* noop */ });
  try { limparCacheQuality(); } catch { /* noop */ }
  try {
    Object.keys(localStorage)
      .filter(k => k.startsWith('webposto-cache-v1:') || k.startsWith('webposto-v2:') || k.startsWith('webposto-v3:'))
      .forEach(k => localStorage.removeItem(k));
    sessionStorage.removeItem('webposto-paginas-visitadas-v1');
    sessionStorage.removeItem('webposto-prefetched-v1');
    sessionStorage.removeItem('webposto-prefetched-v3');
  } catch { /* noop */ }
  limparFluxoCache();
}

export function logoutCliente() {
  // para de receber push neste aparelho (sessão demo não tem inscrição própria)
  try { const s = getClienteSession(); if (!s?._demo) removerPushAoSair(s?.usuario?.id); } catch { /* noop */ }
  localStorage.removeItem(CLIENTE_KEY);
  limparCachesCliente();
  emitSessionChange();
}

function emitSessionChange() {
  try { window.dispatchEvent(new Event('cci:session-change')); } catch { /* noop */ }
}

// ==================== Login ====================

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Verifica credenciais SERVER-SIDE (hash) e obtém tokens via Edge Function
// `auth-login`. A comparação de senha não roda mais no navegador.
// Retorna { access_token, refresh_token, expires_in, usuario } — onde
// usuario traz chaves_api/as_rede embutidos (mas nunca a senha/hash).
async function chamarAuthLogin(email, senha, portal) {
  const emailNorm = (email || '').trim().toLowerCase();
  if (!emailNorm || !senha) throw new Error('Informe e-mail e senha.');
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/auth-login`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON,
        Authorization: `Bearer ${SUPABASE_ANON}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ email: emailNorm, senha, portal }),
    });
  } catch {
    throw new Error('Falha de conexão ao validar credenciais.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'E-mail ou senha invalidos.');
  return data;
}

function expiraEmSeg(expiresIn) {
  return Math.floor(Date.now() / 1000) + (Number(expiresIn) || 3600);
}

export async function loginAdmin(email, senha) {
  const { access_token, refresh_token, expires_in, usuario } =
    await chamarAuthLogin(email, senha, 'admin');
  const session = {
    usuario,
    access_token,
    refresh_token,
    access_exp: expiraEmSeg(expires_in),
    loggedAt: new Date().toISOString(),
  };
  setAdminSession(session);
  return session;
}

// Login do cliente: o auth-login já validou senha/status/portal e devolve o
// usuario com chaves_api/as_rede embutidos. Derivamos o tipoCliente e
// carregamos as empresas da rede (via client já autenticado).
export async function loginCliente(email, senha) {
  const { access_token, refresh_token, expires_in, usuario } =
    await chamarAuthLogin(email, senha, 'cliente');

  const chaveApi = usuario.chaves_api || null;
  const asRede = usuario.as_rede || null;
  let tipoCliente = null;
  if (asRede?.id) tipoCliente = 'autosystem';
  else if (chaveApi?.id) tipoCliente = 'webposto';
  if (!tipoCliente) {
    throw new Error('Este usuário não está vinculado a nenhuma rede.');
  }

  const usuarioLimpo = { ...usuario };
  delete usuarioLimpo.chaves_api;
  delete usuarioLimpo.as_rede;

  // Grava a sessão parcial já com o token pra que a leitura das empresas
  // abaixo use o client autenticado (getAccessTokenAtivo lê daqui).
  const base = {
    usuario: usuarioLimpo,
    tipoCliente,
    chaveApi,
    asRede,
    access_token,
    refresh_token,
    access_exp: expiraEmSeg(expires_in),
    loggedAt: new Date().toISOString(),
  };
  // Zera caches de um usuário anterior neste aparelho (pode ter fechado o
  // navegador sem sair) antes de gravar a sessão nova.
  limparCachesCliente();
  setClienteSession(base);

  // Carrega empresas da rede respeitando empresas_permitidas.
  const col = tipoCliente === 'autosystem' ? 'as_rede_id' : 'chave_api_id';
  const val = tipoCliente === 'autosystem' ? asRede.id : chaveApi.id;
  const { data: emps, error: errEmps } = await supabase
    .from('clientes')
    .select('*')
    .eq(col, val)
    .eq('status', 'ativo')
    .order('nome', { ascending: true });
  if (errEmps) {
    logoutCliente();
    throw new Error('Falha ao carregar empresas da rede: ' + errEmps.message);
  }

  const permitidas = Array.isArray(usuarioLimpo.empresas_permitidas)
    ? usuarioLimpo.empresas_permitidas
    : null;
  const clientesRede = permitidas && permitidas.length > 0
    ? (emps || []).filter(c => permitidas.includes(c.id))
    : (emps || []);
  if (!clientesRede.length) {
    const nomeRede = (asRede || chaveApi)?.nome || '';
    logoutCliente();
    throw new Error(`A rede "${nomeRede}" ainda não tem empresas cadastradas. Contate o administrador.`);
  }

  // Cliente ativo = primeira empresa da rede. O usuario podera trocar no portal.
  const session = { ...base, cliente: clientesRede[0], clientesRede };
  setClienteSession(session);
  return session;
}

// ─── Acesso DEMO: admin vê o portal cliente com nomes fictícios ─────
//
// Cria uma sessão CLIENTE marcada com `_demo: true`, baseada nos dados
// reais de uma rede — Webposto (chave_api) ou Autosystem (as_rede). Nomes reais (rede, empresas,
// vendedores, fornecedores) são substituídos por fictícios via
// utils/demoMascarar.js. Valores numéricos (vendas, totais) são REAIS.
//
// Salva também `_adminOriginal` pra permitir voltar ao admin sem
// re-fazer login.
export async function acessarPortalDemo({ chaveApiId, asRedeId }) {
  const sessaoAdmin = getAdminSession();
  if (!sessaoAdmin?.usuario) throw new Error('Você precisa estar logado como admin pra usar o modo demo.');

  // Importa lazy pra evitar ciclo
  const { mascararRede, mascararEmpresa } = await import('../utils/demoMascarar');

  // 1) Carrega a rede real (Webposto: chaves_api · Autosystem: as_rede — só
  //    id/nome/ativo, nunca as credenciais criptografadas).
  const tipoCliente = asRedeId ? 'autosystem' : 'webposto';
  const { data: rede, error: errCh } = asRedeId
    ? await supabase.from('as_rede').select('id, nome, ativo').eq('id', asRedeId).single()
    : await supabase.from('chaves_api').select('*').eq('id', chaveApiId).single();
  if (errCh || !rede) throw new Error('Rede não encontrada: ' + (errCh?.message || ''));

  // 2) Carrega empresas (clientes) reais dessa rede
  const { data: emps, error: errEmps } = await supabase
    .from('clientes')
    .select('*')
    .eq(asRedeId ? 'as_rede_id' : 'chave_api_id', asRedeId || chaveApiId)
    .eq('status', 'ativo')
    .order('nome', { ascending: true });
  if (errEmps) throw new Error('Falha ao carregar empresas: ' + errEmps.message);
  if (!emps || emps.length === 0) {
    throw new Error('Essa rede não tem empresas cadastradas.');
  }

  // 3) Mascara nomes
  const redeMasc       = mascararRede(rede);
  const empresasMasc   = emps.map(mascararEmpresa);
  const clienteAtivo   = empresasMasc[0];

  // 4) Monta usuario "cliente fictício" com todas as permissões
  // pra ele ver todas as páginas. Mantém ID do admin pra logs.
  const usuarioCliente = {
    id: `demo-${sessaoAdmin.usuario.id}`,
    nome: sessaoAdmin.usuario.nome || 'Demo',
    email: sessaoAdmin.usuario.email,
    tipo: 'cliente',
    status: 'ativo',
    permissoes: [
      'dashboard', 'comercial_vendas', 'comercial_operacao',
      'comercial_produtividade', 'comercial_estoques', 'financeiro',
      'documentos', 'notas_fiscais', 'notas_fiscais_ver_pendentes',
      'sangrias', 'fechamento_caixa',
    ],
    empresas_permitidas: null,
  };

  const sessionDemo = {
    usuario: usuarioCliente,
    cliente: clienteAtivo,
    tipoCliente,
    chaveApi: tipoCliente === 'webposto' ? redeMasc : null,
    asRede: tipoCliente === 'autosystem' ? redeMasc : null,
    clientesRede: empresasMasc,
    loggedAt: new Date().toISOString(),
    _demo: true,
    _adminOriginal: {
      usuarioId: sessaoAdmin.usuario.id,
      nome:      sessaoAdmin.usuario.nome,
      email:     sessaoAdmin.usuario.email,
    },
  };
  limparCachesCliente(); // não mistura cache de outra rede com a demo
  setClienteSession(sessionDemo);
  return sessionDemo;
}

// Volta da demo pro admin: limpa sessão cliente, mantém admin original.
export function sairModoDemo() {
  const session = getClienteSession();
  if (!session?._demo) return;
  localStorage.removeItem(CLIENTE_KEY);
  // Limpa cache webposto pra evitar vazar dados entre redes demo
  limparCachesCliente();
  emitSessionChange();
}

// Troca a empresa ativa na sessao (usado pelo seletor no header do cliente)
export function trocarEmpresaAtiva(empresaId) {
  const session = getClienteSession();
  if (!session) return null;
  const nova = (session.clientesRede || []).find(c => c.id === empresaId);
  if (!nova) return null;
  setClienteSession({ ...session, cliente: nova });
  return nova;
}

// Atualiza campos de UMA empresa na sessao em memoria (ex.: apelido recem
// salvo) sem exigir re-login. Emite cci:session-change para reatividade.
export function atualizarEmpresaNaSessao(empresaId, patch) {
  const session = getClienteSession();
  if (!session) return;
  const clientesRede = (session.clientesRede || []).map(c =>
    c.id === empresaId ? { ...c, ...patch } : c,
  );
  const cliente = session.cliente?.id === empresaId
    ? { ...session.cliente, ...patch }
    : session.cliente;
  setClienteSession({ ...session, clientesRede, cliente });
}

// ==================== Permissoes ====================

export function hasPermissaoAdmin(chave) {
  const session = getAdminSession();
  return !!session?.usuario?.permissoes?.includes(chave);
}

export function hasPermissaoCliente(chave) {
  const session = getClienteSession();
  return !!session?.usuario?.permissoes?.includes(chave);
}

// ==================== Permissões em tempo real ====================
// O admin mudou as permissões (ou empresas/nível) do usuário: relê o cadastro,
// renova o token (o JWT carrega as permissões que a RLS usa) e atualiza a sessão
// — menu e rotas reagem na hora, sem sair e entrar. Usuário desativado → sai.
// Retorna { mudou, adicionadas, removidas, inativo }.
const ordenadas = (a) => [...(a || [])].map(String).sort();
const iguais = (a, b) => JSON.stringify(ordenadas(a)) === JSON.stringify(ordenadas(b));

export async function sincronizarPermissoes(portal) {
  const key = portal === 'admin' ? ADMIN_KEY : CLIENTE_KEY;
  let sessao;
  try { sessao = JSON.parse(localStorage.getItem(key) || 'null'); } catch { sessao = null; }
  const id = sessao?.usuario?.id;
  if (!id || sessao?._demo) return { mudou: false };

  const { data: row, error } = await supabase
    .from('cci_usuarios_sistema')
    .select('id, permissoes, empresas_permitidas, status, nivel_admin, is_master')
    .eq('id', id)
    .maybeSingle();
  if (error || !row) return { mudou: false };

  if (row.status && row.status !== 'ativo') {
    if (portal === 'admin') logoutAdmin(); else logoutCliente();
    return { mudou: true, inativo: true };
  }

  const u = sessao.usuario;
  const mudouPerms = !iguais(u.permissoes, row.permissoes);
  const mudouEmpresas = !iguais(u.empresas_permitidas, row.empresas_permitidas);
  const mudouNivel = (u.nivel_admin ?? null) !== (row.nivel_admin ?? null) || !!u.is_master !== !!row.is_master;
  if (!mudouPerms && !mudouEmpresas && !mudouNivel) return { mudou: false };

  await forcarRenovacao(portal); // novo JWT com as permissões atuais
  // relê a sessão (a renovação gravou os tokens novos) e troca só o usuário
  let atual;
  try { atual = JSON.parse(localStorage.getItem(key) || 'null') || sessao; } catch { atual = sessao; }
  const nova = { ...atual, usuario: { ...atual.usuario, permissoes: row.permissoes || [],
    empresas_permitidas: row.empresas_permitidas ?? null, nivel_admin: row.nivel_admin, is_master: row.is_master } };

  // Cliente: empresas liberadas mudaram → refaz a lista da rede
  if (portal !== 'admin' && mudouEmpresas) {
    const col = nova.tipoCliente === 'autosystem' ? 'as_rede_id' : 'chave_api_id';
    const val = nova.tipoCliente === 'autosystem' ? nova.asRede?.id : nova.chaveApi?.id;
    if (val) {
      const { data: emps } = await supabase.from('clientes').select('*').eq(col, val).eq('status', 'ativo').order('nome', { ascending: true });
      const perm = Array.isArray(row.empresas_permitidas) && row.empresas_permitidas.length ? row.empresas_permitidas : null;
      const rede = perm ? (emps || []).filter(c => perm.includes(c.id)) : (emps || []);
      if (rede.length) {
        nova.clientesRede = rede;
        if (!rede.some(c => c.id === nova.cliente?.id)) nova.cliente = rede[0];
      }
    }
  }

  if (portal === 'admin') setAdminSession(nova); else setClienteSession(nova);
  const antes = new Set(u.permissoes || []), depois = new Set(row.permissoes || []);
  return {
    mudou: true,
    adicionadas: [...depois].filter(p => !antes.has(p)),
    removidas: [...antes].filter(p => !depois.has(p)),
  };
}

// Ao carregar o app: limpa segredos de sessões gravadas antes da correção do
// auth-login (ver limparSegredosSessao). Uma leitura basta.
try { getClienteSession(); } catch { /* noop */ }
