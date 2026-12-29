import { supabase } from '../lib/supabase';

// Colunas seguras (NUNCA inclui senha/senha_hash — o RLS revoga o SELECT
// dessas colunas). Todo select da tabela usa esta lista.
const COLS = 'id, nome, email, tipo, chave_api_id, as_rede_id, permissoes, status, is_master, nivel_admin, empresas_permitidas, acesso_redes, expediente, ultimo_acesso, observacoes, criado_por, created_at, updated_at';

// ========== Hierarquia de níveis de admin (1..3) ==========
// N3 gere N2/N1/clientes (não N3); N2 gere N1/clientes; N1 não gere ninguém.
// Só N3 define/altera o nível. Espelha a matriz do banco (cci_pode_gerir_usuario)
// só para habilitar/ocultar controles na UI — o enforcement real é no DB.
export const NIVEIS_ADMIN = [
  { v: 1, label: 'Nível 1', desc: 'Sem acesso à gestão de usuários' },
  { v: 2, label: 'Nível 2', desc: 'Gerencia N1 e clientes' },
  { v: 3, label: 'Nível 3', desc: 'Gerencia N2, N1 e clientes' },
];

export function nivelAdmin(usuario) {
  if (!usuario || usuario.tipo !== 'admin') return null;
  return usuario.nivel_admin ?? (usuario.is_master ? 3 : 1);
}

// Admin N3 = acesso total: tem TODAS as permissões de admin, inclusive as que
// forem criadas depois (não depende da lista marcada — ninguém gere um N3,
// nem ele mesmo). Aplicado ao ler a sessão (useAdminSession/getAdminSession);
// no servidor, o equivalente é o claim cci_nivel_admin = 3.
export function expandirSessaoAdmin(session) {
  const usuario = session?.usuario;
  if (nivelAdmin(usuario) !== 3) return session;
  const todas = PERMISSOES_ADMIN.map(p => p.key);
  const permissoes = [...new Set([...(usuario.permissoes || []), ...todas])];
  return { ...session, usuario: { ...usuario, permissoes } };
}

// O ator (sessão) pode gerir a área de usuários? (N2+)
export function podeGerirUsuarios(ator) {
  return nivelAdmin(ator) >= 2;
}

// O ator pode definir/alterar níveis? (só N3)
export function podeDefinirNivel(ator) {
  return nivelAdmin(ator) === 3;
}

// O ator pode gerir (editar/excluir) este alvo? Espelha cci_pode_gerir_usuario.
export function podeGerirUsuario(ator, alvo) {
  if (!ator || !alvo) return false;
  if (ator.tipo === 'admin') {
    const n = nivelAdmin(ator);
    if (n < 2) return false;
    if (alvo.tipo === 'cliente') return true;
    const na = nivelAdmin(alvo);           // alvo admin
    if (na === 3) return false;            // ninguém gere N3 (nem self)
    if (n === 3) return true;              // N3 gere N1/N2
    if (n === 2) return na === 1;          // N2 só gere N1
    return false;
  }
  // ator cliente-gerente: só clientes da própria rede
  return alvo.tipo === 'cliente'
    && ((ator.chave_api_id && alvo.chave_api_id === ator.chave_api_id)
     || (ator.as_rede_id && alvo.as_rede_id === ator.as_rede_id))
    && (ator.permissoes || []).includes('gerenciar_usuarios');
}

// ========== Catalogo de permissoes ==========
// Usado pela UI pra renderizar os checkboxes. Cada chave deve
// bater com a string armazenada em cci_usuarios_sistema.permissoes.

export const PERMISSOES_ADMIN = [
  { key: 'dashboard', label: 'Dashboard', grupo: 'Principal' },
  { key: 'clientes', label: 'Clientes', grupo: 'Cadastros' },
  { key: 'colaboradores', label: 'Colaboradores', grupo: 'Cadastros' },
  { key: 'usuarios', label: 'Usuários do Sistema', grupo: 'Cadastros' },
  { key: 'fornecedores', label: 'Fornecedores', grupo: 'Cadastros' },
  { key: 'plano_contas', label: 'Plano de Contas', grupo: 'Cadastros' },
  { key: 'motivos', label: 'Motivos de Movimentação', grupo: 'Cadastros' },
  { key: 'contas_pagar', label: 'Contas a Pagar', grupo: 'Financeiro' },
  { key: 'contas_receber', label: 'Contas a Receber', grupo: 'Financeiro' },
  { key: 'banco_inter', label: 'Banco Inter (extrato e saldo da CCI)', grupo: 'Financeiro' },
  { key: 'contratos', label: 'Contratos (ativos, propostas, catálogo de serviços e cobrança do BPO)', grupo: 'Financeiro' },
  { key: 'tarefas', label: 'Tarefas (rotinas e validação dos funcionários dos clientes)', grupo: 'Consultoria' },
  { key: 'fiscal', label: 'Notas Fiscais e Agendamento', grupo: 'Fiscal' },
  { key: 'notas_fiscais', label: 'Manifestação de Notas (validar e lançar)', grupo: 'Fiscal' },
  { key: 'bpo_contas_pagar', label: 'Contas a pagar (agenda e inclusão no banco p/ autorização)', grupo: 'BPO' },
  { key: 'bpo_contas_receber', label: 'Contas a receber do cliente (notas a prazo, faturas, cheques e cartões)', grupo: 'BPO' },
  { key: 'outras_contas', label: 'Outras contas a pagar (BPO)', grupo: 'BPO' },
  { key: 'acessos', label: 'Acessos (logins e senhas de adquirentes/plataformas dos clientes)', grupo: 'BPO' },
  { key: 'parametros', label: 'Parâmetros', grupo: 'Consultoria' },
  { key: 'relatorios_cliente', label: 'Relatórios por Cliente', grupo: 'Consultoria' },
  { key: 'relatorios_bi', label: 'Relatórios de BI (Power BI)', grupo: 'Consultoria' },
  { key: 'analise_ia', label: 'Análise com IA (Claude)', grupo: 'Consultoria' },
  { key: 'conciliacao_caixas', label: 'Conciliação de Caixas', grupo: 'BPO' },
  { key: 'lmc', label: 'LMC · Livro de Movimentação de Combustíveis (Webposto)', grupo: 'BPO' },
  { key: 'caixa_administrativo', label: 'Caixa Administrativo', grupo: 'BPO' },
  { key: 'uso_portal', label: 'Uso do Portal (analytics)', grupo: 'Comunicação' },
  { key: 'pendencias', label: 'Pendências (dúvidas enviadas aos clientes e respostas)', grupo: 'BPO' },
  { key: 'portal_demo', label: 'Portal cliente · Demo', grupo: 'Configurações' },
  { key: 'webposto_sync', label: 'Webposto · Sincronia de vendas (cache)', grupo: 'Configurações' },
];

export const PERMISSOES_CLIENTE = [
  { key: 'dashboard', label: 'Visão Geral', grupo: 'Principal' },
  { key: 'tarefas', label: 'Minhas tarefas (rotinas definidas pela CCI)', grupo: 'Principal' },
  { key: 'dre', label: 'DRE', grupo: 'Relatórios' },
  { key: 'fluxo_caixa', label: 'Fluxo de Caixa', grupo: 'Relatórios' },
  { key: 'relatorios_bi', label: 'Relatórios de BI (Power BI)', grupo: 'Relatórios' },
  { key: 'comercial_vendas', label: 'Comercial · Vendas', grupo: 'Comercial' },
  { key: 'comercial_operacao', label: 'Comercial · Operação', grupo: 'Comercial' },
  { key: 'comercial_produtividade', label: 'Comercial · Produtividade', grupo: 'Comercial',
    // Abas da página de Produtividade (controle por aba). `tipo` filtra por ERP:
    // autosystem tem Rank; webposto tem Pista; Conveniência existe nos dois.
    abas: [
      { key: 'produtividade_rank',         label: 'Rank',         tipo: 'autosystem' },
      { key: 'produtividade_pista',        label: 'Pista',        tipo: 'webposto' },
      { key: 'produtividade_conveniencia', label: 'Conveniência' },
    ] },
  { key: 'comercial_estoques', label: 'Comercial · Análise de Estoques', grupo: 'Comercial',
    // Abas (categorias) da Análise de Estoques. `abasOpcionais`: se NENHUMA aba
    // for marcada, o usuário vê TODAS as categorias (comportamento antigo /
    // retrocompatível). Ao marcar uma ou mais, ele passa a ver apenas as marcadas.
    abasOpcionais: true,
    abas: [
      { key: 'estoques_automotivos',  label: 'Automotivos' },
      { key: 'estoques_conveniencia', label: 'Conveniência' },
      { key: 'estoques_combustivel',  label: 'Combustíveis' },
    ] },
  { key: 'compras',           label: 'Compras · Criar pedidos',         grupo: 'Comercial' },
  { key: 'compras_liberar',   label: 'Compras · Liberar pedidos',       grupo: 'Comercial' },
  { key: 'sangrias', label: 'Sangrias (lançar a contagem)', grupo: 'Operacional' },
  { key: 'sangrias_consultar', label: 'Consultar sangrias (só visualiza os fechamentos enviados)', grupo: 'Operacional' },
  { key: 'fechamento_caixa', label: 'Fechamento de caixa (vendas, recebimentos, ajustes, devoluções e aferições)', grupo: 'Operacional' },
  { key: 'caixa_administrativo', label: 'Caixa Administrativo · conciliar sangrias com depósitos nas contas caixa (só Webposto)', grupo: 'Operacional' },
  { key: 'sangrias_tarefa_deposito', label: 'Sangrias · Criar tarefa de depósito em banco', grupo: 'Operacional' },
  { key: 'documentos', label: 'Documentos', grupo: 'Operacional' },
  { key: 'financeiro', label: 'Financeiro', grupo: 'Operacional' },
  { key: 'notas_fiscais', label: 'Notas Fiscais (manifestação)', grupo: 'Operacional' },
  // `soCci`: só admin N2/N3 concede — o gerente do cliente não repassa nem se
  // tiver (o banco garante em cci_validar_concessao, migration 280).
  { key: 'notas_fiscais_ver_pendentes', label: 'Notas Fiscais · ver as notas pendentes sem escanear', grupo: 'Operacional', soCci: true },
  { key: 'bpo_contas_pagar', label: 'Contas a pagar (BPO) · agenda de pagamentos', grupo: 'Operacional' },
  { key: 'bpo_contas_pagar_autorizar', label: 'Contas a pagar (BPO) · marcar como autorizada no banco', grupo: 'Operacional' },
  { key: 'bpo_contas_receber', label: 'Contas a receber (BPO) · clientes a prazo em aberto', grupo: 'Operacional' },
  { key: 'outras_contas', label: 'Outras contas a pagar', grupo: 'Operacional' },
  { key: 'acessos', label: 'Acessos (logins e senhas de adquirentes/plataformas)', grupo: 'Operacional' },
  { key: 'lmc', label: 'LMC · Livro de Movimentação de Combustíveis (só Webposto, visualização)', grupo: 'Operacional' },
  { key: 'lmc_editar', label: 'LMC gerencial · lançar o escritural real e o motivo (não altera o LMC do Webposto)', grupo: 'Operacional' },
  { key: 'pendencias', label: 'Pendências', grupo: 'Atendimento' },
  { key: 'trocar_empresa', label: 'Alternar entre empresas da rede', grupo: 'Administração da Rede' },
  { key: 'gerenciar_usuarios', label: 'Gerenciar usuários da rede', grupo: 'Administração da Rede' },
  { key: 'configuracoes', label: 'Configurações de rede', grupo: 'Administração da Rede' },
];

// O que o gerente da rede pode CONCEDER: o que ele tem, menos as reservadas à CCI.
export function concediveisPeloGerente(usuario) {
  const reservadas = new Set(PERMISSOES_CLIENTE.filter(p => p.soCci).map(p => p.key));
  return new Set((usuario?.permissoes || []).filter(k => !reservadas.has(k)));
}

export function permissoesPorTipo(tipo) {
  return tipo === 'cliente' ? PERMISSOES_CLIENTE : PERMISSOES_ADMIN;
}

export function todasPermissoes(tipo) {
  // Inclui as chaves de página E as chaves de aba (sub-permissões).
  return permissoesPorTipo(tipo).flatMap(p => [p.key, ...(p.abas || []).map(a => a.key)]);
}

// ========== Hierarquia por permissões ==========
// Regra: admin só vê/atribui as permissões que ele próprio tem.
// Master tem TODAS automaticamente (independente do array).

// Retorna o conjunto efetivo de permissões — master => todas.
export function permissoesEfetivas(usuario) {
  if (!usuario) return [];
  if (usuario.is_master) return todasPermissoes(usuario.tipo || 'admin');
  return Array.isArray(usuario.permissoes) ? usuario.permissoes : [];
}

// Filtra o catálogo pra mostrar só o que `usuarioLogado` pode delegar.
export function permissoesQuePodeDelegar(usuarioLogado, tipoAlvo = 'admin') {
  const efetivas = new Set(permissoesEfetivas(usuarioLogado));
  return permissoesPorTipo(tipoAlvo).filter(p => efetivas.has(p.key));
}

export function podeDelegarPermissao(usuarioLogado, permissaoKey) {
  if (!usuarioLogado) return false;
  if (usuarioLogado.is_master) return true;
  return (usuarioLogado.permissoes || []).includes(permissaoKey);
}

// Cascata: propaga remoção de permissões pra subordinados via RPC.
// Master nunca perde permissão (já é tudo automático).
export async function cascataRevogarPermissoes(adminId, permissoesRemovidas) {
  if (!adminId || !Array.isArray(permissoesRemovidas) || permissoesRemovidas.length === 0) {
    return 0;
  }
  const { data, error } = await supabase.rpc('cascata_revogar_permissoes', {
    p_admin_id: adminId,
    p_permissoes_removidas: permissoesRemovidas,
  });
  if (error) throw error;
  return data || 0;
}

// ========== CRUD ==========

export async function listarUsuarios() {
  const { data, error } = await supabase
    .from('cci_usuarios_sistema')
    .select(`${COLS}, chaves_api(id, nome, provedor), as_rede(id, nome, slug)`)
    .order('nome', { ascending: true });
  if (error) throw error;
  return data || [];
}

// Lista somente usuarios de uma rede especifica (usado pelo admin da rede).
// Aceita assinatura legada `listarUsuariosDaRede(chaveApiId)` ou objeto
// `{ chave_api_id, as_rede_id }` (autosystem).
export async function listarUsuariosDaRede(arg) {
  const opts = typeof arg === 'string' || arg == null
    ? { chave_api_id: arg }
    : arg;
  const { chave_api_id, as_rede_id } = opts;
  if (!chave_api_id && !as_rede_id) return [];
  let query = supabase
    .from('cci_usuarios_sistema')
    .select(COLS)
    .eq('tipo', 'cliente');
  if (chave_api_id) query = query.eq('chave_api_id', chave_api_id);
  if (as_rede_id)   query = query.eq('as_rede_id',   as_rede_id);
  const { data, error } = await query.order('nome', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function buscarUsuario(id) {
  const { data, error } = await supabase
    .from('cci_usuarios_sistema')
    .select(`${COLS}, chaves_api(id, nome, provedor)`)
    .eq('id', id)
    .single();
  if (error) throw error;
  return data;
}

export async function criarUsuario(campos) {
  const payload = sanitizarPayload(campos);
  const senha = payload.senha;
  delete payload.senha;                 // nunca grava texto puro
  if (!senha) throw new Error('Informe uma senha inicial para o usuário.');
  // Escrita só via RPC SECURITY DEFINER (valida a hierarquia no banco).
  const { data: novoId, error } = await supabase.rpc('cci_gerir_criar_usuario', { p_dados: payload });
  if (error) throw error;
  // Define a senha já com HASH (server-side, via RPC autorizado).
  const { error: errSenha } = await supabase.rpc('cci_admin_definir_senha', { p_usuario_id: novoId, p_senha: senha });
  if (errSenha) throw new Error('Usuário criado, mas falha ao definir a senha: ' + errSenha.message);
  return { id: novoId };
}

export async function atualizarUsuario(id, campos) {
  const payload = sanitizarPayload(campos);
  const senha = payload.senha;
  delete payload.senha;

  // Escrita só via RPC SECURITY DEFINER (valida a matriz + só N3 muda nível).
  const { error } = await supabase.rpc('cci_gerir_atualizar_usuario', { p_id: id, p_dados: payload });
  if (error) throw error;

  // Redes/empresas do admin N1 (migration 238) — só quando o painel mexeu e
  // só p/ admin (a RPC recusa usuário cliente: "valem só para usuários admin").
  if ('acesso_redes' in campos && payload.tipo === 'admin') await definirAcessoRedes(id, campos.acesso_redes);

  // Troca de senha (se informada) — com HASH server-side.
  if (senha) {
    const { error: errSenha } = await supabase.rpc('cci_admin_definir_senha', { p_usuario_id: id, p_senha: senha });
    if (errSenha) throw new Error('Dados salvos, mas falha ao atualizar a senha: ' + errSenha.message);
  }
  return { id };
}

// Redes e empresas que um admin N1 acessa. null = todas (padrão);
// { chaves_api: [], as_redes: [], empresas: [] } = rede inteira ou empresa avulsa.
// Vale via RLS em clientes/chaves_api/as_rede/empresas_api (migration 238).
export async function definirAcessoRedes(id, acesso) {
  const { error } = await supabase.rpc('cci_definir_acesso_redes', { p_id: id, p_acesso: acesso ?? null });
  if (error) throw error;
}

// O próprio usuário troca a senha (modal "Meu perfil"): o servidor confere a
// senha atual (hash) e grava a nova — migration 202.
export async function alterarMinhaSenha(atual, nova) {
  const { error } = await supabase.rpc('cci_alterar_minha_senha', { p_atual: atual, p_nova: nova });
  if (error) throw error;
}

// Horário de trabalho (avisos de tarefa só dentro dele; null = a qualquer hora).
// RPC valida quem pode (CCI ou gestor da rede) e o formato — migration 230.
export async function definirExpediente(usuarioId, expediente) {
  const { error } = await supabase.rpc('cci_definir_expediente', { p_usuario: usuarioId, p_expediente: expediente });
  if (error) throw error;
}

export async function excluirUsuario(id) {
  const { error } = await supabase.rpc('cci_gerir_excluir_usuario', { p_id: id });
  if (error) throw error;
}

// Senha temporária aleatória (10 caracteres, sem os ambíguos 0/O/1/l/I).
// Antes o reset usava sempre "123456" — qualquer um que soubesse disso entrava
// na conta resetada até o usuário trocar.
export function gerarSenhaTemporaria(tamanho = 10) {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint32Array(tamanho);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (n) => alfabeto[n % alfabeto.length]).join('');
}

// Reseta a senha para uma temporária aleatória (server-side, com hash).
// Autorização é a mesma da edição (cci_admin_definir_senha valida). Retorna a
// senha definida, que a tela mostra uma única vez para o admin repassar.
export async function resetarSenha(id, senha = gerarSenhaTemporaria()) {
  const { error } = await supabase.rpc('cci_admin_definir_senha', { p_usuario_id: id, p_senha: senha });
  if (error) throw error;
  return senha;
}

function sanitizarPayload(campos) {
  const p = { ...campos };
  delete p.id;
  delete p.created_at;
  delete p.updated_at;
  delete p.chaves_api; // relacao retornada pelo select
  delete p.as_rede;    // idem (autosystem)
  delete p.rede_tipo;  // campo de UI, nao existe na tabela
  delete p.acesso_redes; // RPC própria (definirAcessoRedes)

  if (p.tipo === 'admin') {
    p.chave_api_id = null;
    p.as_rede_id = null;
    p.empresas_permitidas = null;
  } else {
    // tipo=cliente: garante XOR (chave_api OU as_rede, nunca os dois)
    if (p.chave_api_id) p.as_rede_id = null;
    else if (p.as_rede_id) p.chave_api_id = null;
  }
  // Array vazio equivale a null (acesso total na rede)
  if (Array.isArray(p.empresas_permitidas) && p.empresas_permitidas.length === 0) {
    p.empresas_permitidas = null;
  }
  p.email = (p.email || '').trim().toLowerCase();
  p.nome = (p.nome || '').trim();
  p.permissoes = Array.isArray(p.permissoes) ? p.permissoes : [];
  return p;
}
