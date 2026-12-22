// CRUD de pendências CCI ↔ cliente.
//
// Pendência = assunto criado pelo admin que o cliente precisa responder
// ou tomar ciência (ex.: "o que é este PIX no extrato?"). Vai para a rede
// inteira, uma empresa ou PESSOAS específicas (destinatarios). O cliente é
// avisado no sino/push (gatilho no banco — migration 246), vê um aviso ao
// abrir o app que leva à página Pendências e responde por lá. Fica aberta até
// o admin marcar como resolvida.

import { supabase } from '../lib/supabase';
import { listarUsuariosDaRede } from './usuariosSistemaService';
import { comprimirImagem } from '../utils/comprimirImagem';

const ehUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));

export const PRIORIDADES = [
  { key: 'alta',  label: 'Alta',  cor: 'rose'    },
  { key: 'media', label: 'Média', cor: 'amber'   },
  { key: 'baixa', label: 'Baixa', cor: 'emerald' },
];

// ─── Admin: destinos (redes, empresas e pessoas) ─────────────

// Redes dos dois ERPs + empresas ativas, para o "Direcionar para".
export async function listarDestinos() {
  const [wp, as, cli] = await Promise.all([
    supabase.from('chaves_api').select('id, nome').is('excluida_em', null).order('nome'),
    supabase.from('as_rede').select('id, nome').order('nome'),
    supabase.from('clientes').select('id, nome, chave_api_id, as_rede_id').eq('status', 'ativo').order('nome'),
  ]);
  const erro = wp.error || as.error || cli.error;
  if (erro) throw erro;
  return {
    redes: [
      ...(wp.data || []).map(r => ({ tipo: 'webposto',   id: r.id, nome: r.nome })),
      ...(as.data || []).map(r => ({ tipo: 'autosystem', id: r.id, nome: r.nome })),
    ],
    clientes: cli.data || [],
  };
}

// Usuários ATIVOS do cliente naquela rede (quem pode receber a pendência).
// Com `clienteId`, só quem enxerga aquela empresa (empresas_permitidas).
export async function listarPessoasDaRede({ chaveApiId = null, asRedeId = null, clienteId = null } = {}) {
  const usuarios = await listarUsuariosDaRede({ chave_api_id: chaveApiId, as_rede_id: asRedeId });
  return usuarios
    .filter(u => u.status === 'ativo')
    .filter(u => !clienteId || !u.empresas_permitidas?.length || u.empresas_permitidas.includes(clienteId))
    .map(u => ({
      id: u.id,
      nome: u.nome,
      email: u.email,
      // quem administra os usuários da rede (em geral o proprietário/gestor) —
      // hoje nenhum usuário de cliente usa is_master, então a pista é a permissão
      gestor: !!u.is_master || (u.permissoes || []).includes('gerenciar_usuarios'),
      // sem "Pendências" no menu a pessoa chega pelo aviso ou pela notificação
      temPagina: !!u.is_master || (u.permissoes || []).includes('pendencias'),
    }))
    .sort((a, b) => (Number(b.gestor) - Number(a.gestor)) || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
}

// ─── Admin: CRUD ─────────────────────────────────────────────

// Conta pendências abertas (status='aberta'). Usado pelo badge da sidebar.
export async function contarAbertasAdmin() {
  const { count, error } = await supabase
    .from('cci_pendencias')
    .select('*', { count: 'exact', head: true })
    .eq('status', 'aberta');
  if (error) throw error;
  return count || 0;
}

export async function listarPendencias({ status = null, chaveApiId = null, asRedeId = null, clienteId = null } = {}) {
  let q = supabase
    .from('cci_pendencias')
    .select(`
      *,
      chave_api:chaves_api!cci_pendencias_chave_api_id_fkey ( id, nome ),
      as_rede:as_rede!cci_pendencias_as_rede_id_fkey        ( id, nome ),
      cliente:clientes!cci_pendencias_cliente_id_fkey       ( id, nome, chave_api_id, as_rede_id ),
      anexos:cci_pendencia_anexo ( ${COLS_ANEXO} ),
      criada_por_usuario:cci_usuarios_sistema!cci_pendencias_criada_por_fkey   ( id, nome ),
      resolvida_por_usuario:cci_usuarios_sistema!cci_pendencias_resolvida_por_fkey ( id, nome )
    `)
    .order('criada_em', { ascending: false });
  if (status)     q = q.eq('status', status);
  if (chaveApiId) q = q.eq('chave_api_id', chaveApiId);
  if (asRedeId)   q = q.eq('as_rede_id', asRedeId);
  if (clienteId)  q = q.eq('cliente_id', clienteId);
  const { data, error } = await q;
  if (error) throw error;
  const lista = data || [];

  // Nomes dos destinatários (uuid[] não tem embed no PostgREST)
  const ids = [...new Set(lista.flatMap(p => p.destinatarios || []))];
  if (ids.length > 0) {
    const { data: us, error: errUs } = await supabase
      .from('cci_usuarios_sistema').select('id, nome').in('id', ids);
    if (errUs) throw errUs;
    const nomes = new Map((us || []).map(u => [u.id, u.nome]));
    lista.forEach(p => {
      p.destinatarios_usuarios = (p.destinatarios || []).map(id => ({ id, nome: nomes.get(id) || 'usuário excluído' }));
    });
  }
  return lista;
}

export async function criarPendencia(payload) {
  const { titulo, descricao, prioridade, chaveApiId, asRedeId, clienteId, destinatarios, mostrarApos, mostrarAte, recorrencia, criadaPor } = payload;
  if (!titulo)      throw new Error('Título obrigatório.');
  if (!chaveApiId && !asRedeId && !clienteId) throw new Error('Selecione a rede ou a empresa.');
  if (!['alta', 'media', 'baixa'].includes(prioridade)) throw new Error('Prioridade inválida.');

  const { data, error } = await supabase
    .from('cci_pendencias')
    .insert({
      titulo,
      descricao:    descricao || null,
      prioridade,
      // empresa específica já define a rede; senão vai a rede (um dos dois ERPs)
      chave_api_id: clienteId ? null : (chaveApiId || null),
      as_rede_id:   clienteId ? null : (asRedeId   || null),
      cliente_id:   clienteId  || null,
      destinatarios: destinatarios?.length ? destinatarios : null, // null = todos do escopo
      mostrar_apos: mostrarApos || null,
      mostrar_ate:  mostrarAte  || null,
      recorrencia:  recorrencia || null,
      criada_por:   criadaPor   || null, // o banco carimba pelo JWT
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function atualizarPendencia(id, payload) {
  const update = {};
  if (payload.titulo      !== undefined) update.titulo       = payload.titulo;
  if (payload.descricao   !== undefined) update.descricao    = payload.descricao;
  if (payload.prioridade  !== undefined) update.prioridade   = payload.prioridade;
  if (payload.mostrarApos !== undefined) update.mostrar_apos = payload.mostrarApos || null;
  if (payload.mostrarAte  !== undefined) update.mostrar_ate  = payload.mostrarAte  || null;
  if (payload.recorrencia !== undefined) update.recorrencia  = payload.recorrencia || null;
  // quem entra na lista é avisado pelo banco; null = todos do escopo
  if (payload.destinatarios !== undefined) update.destinatarios = payload.destinatarios?.length ? payload.destinatarios : null;
  const { data, error } = await supabase
    .from('cci_pendencias')
    .update(update)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function resolverPendencia(id, usuarioId) {
  const { data, error } = await supabase
    .from('cci_pendencias')
    .update({
      status:        'resolvida',
      resolvida_em:  new Date().toISOString(),
      resolvida_por: usuarioId || null,
    })
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function reabrirPendencia(id) {
  const { data, error } = await supabase
    .from('cci_pendencias')
    .update({
      status: 'aberta',
      resolvida_em:  null,
      resolvida_por: null,
    })
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function excluirPendencia(id) {
  // os registros dos anexos caem no cascade; os arquivos do bucket, não
  const { data: anexos } = await supabase.from('cci_pendencia_anexo').select('storage_path').eq('pendencia_id', id);
  if (anexos?.length) await supabase.storage.from(BUCKET_ANEXOS).remove(anexos.map(a => a.storage_path)).catch(() => {});
  const { error } = await supabase
    .from('cci_pendencias')
    .delete()
    .eq('id', id);
  if (error) throw error;
}

// ─── Anexos (print, imagem ou arquivo) ───────────────────────
// Bucket privado (migration 257), caminho {pendencia_id}/{uuid}.ext; lê quem vê a
// pendência. Os anexos da própria pendência têm resposta_id nulo.

const BUCKET_ANEXOS = 'pendencias-anexos';
const COLS_ANEXO = 'id, pendencia_id, resposta_id, nome, storage_path, mime, tamanho, criado_em';
export const LIMITE_ANEXO_MB = 15;
export const ACEITA_ANEXOS = 'image/*,.pdf,.xls,.xlsx,.csv,.doc,.docx,.txt,.xml,.zip,.ofx';

// Anexos da pendência (sem os das respostas), do embed da listagem.
export const anexosDaPendencia = (p) => (p?.anexos || [])
  .filter(a => !a.resposta_id)
  .sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)));

// Arquivos de um evento de colar (print copiado da tela).
export function arquivosColados(e) {
  // colar texto num campo (ex.: célula do Excel, que também traz uma imagem) é texto
  const campoTexto = /^(INPUT|TEXTAREA)$/.test(e.target?.tagName || '');
  if (campoTexto && [...(e.clipboardData?.types || [])].includes('text/plain')) return [];
  const itens = [...(e.clipboardData?.items || [])].filter(i => i.kind === 'file');
  const agora = new Date().toLocaleString('pt-BR').replace(/[/:]/g, '-').replace(/,?\s+/g, '_');
  return itens.map(i => i.getAsFile()).filter(Boolean).map((f, n) => (
    // print colado vem como "image.png": dá um nome que diga o que é
    /^image\.\w+$/i.test(f.name) ? new File([f], `print_${agora}${n ? `_${n + 1}` : ''}.${f.type.split('/')[1] || 'png'}`, { type: f.type }) : f
  ));
}

export async function anexarArquivo(pendenciaId, arquivo, { respostaId = null } = {}) {
  // print de tela tem texto miúdo: só reduz imagem grande
  const file = arquivo.type?.startsWith('image/') && arquivo.size > 1.5 * 1024 * 1024 ? await comprimirImagem(arquivo) : arquivo;
  if (file.size > LIMITE_ANEXO_MB * 1024 * 1024) throw new Error(`"${arquivo.name}" passa de ${LIMITE_ANEXO_MB} MB.`);
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const path = `${pendenciaId}/${crypto.randomUUID()}.${ext}`;
  const tipo = file.type || 'application/octet-stream';
  const up = await supabase.storage.from(BUCKET_ANEXOS).upload(path, file, { contentType: tipo });
  if (up.error) throw new Error(`Falha no envio de "${arquivo.name}": ${up.error.message}`);
  const { data, error } = await supabase.from('cci_pendencia_anexo').insert({
    pendencia_id: pendenciaId, resposta_id: respostaId,
    nome: String(file.name || 'arquivo').slice(0, 200), // só exibição; o caminho é um uuid
    storage_path: path, mime: tipo, tamanho: file.size,
  }).select(COLS_ANEXO).single();
  if (error) {
    await supabase.storage.from(BUCKET_ANEXOS).remove([path]).catch(() => {});
    throw error;
  }
  return data;
}

export async function removerAnexo(anexo) {
  const { error } = await supabase.from('cci_pendencia_anexo').delete().eq('id', anexo.id);
  if (error) throw error;
  await supabase.storage.from(BUCKET_ANEXOS).remove([anexo.storage_path]).catch(() => {});
}

// URL assinada (5 min) p/ abrir/baixar.
export async function urlAnexo(anexo, { download = false } = {}) {
  const { data, error } = await supabase.storage.from(BUCKET_ANEXOS)
    .createSignedUrl(anexo.storage_path, 300, download ? { download: anexo.nome } : undefined);
  if (error) throw error;
  return data.signedUrl;
}

// ─── Respostas ────────────────────────────────────────────────

export async function listarRespostas(pendenciaId) {
  const { data, error } = await supabase
    .from('cci_pendencia_resposta')
    .select('*')
    .eq('pendencia_id', pendenciaId)
    .order('criada_em', { ascending: true });
  if (error) throw error;
  return data || [];
}

// autor_tipo/autor_id/autor_nome são carimbados pelo banco a partir do JWT
// (migration 246) — o que vai daqui é só o valor inicial.
export async function adicionarResposta({ pendenciaId, autorTipo, autorId, autorNome, texto }) {
  if (!pendenciaId) throw new Error('Pendência obrigatória.');
  if (!texto)       throw new Error('Texto obrigatório.');
  const { data, error } = await supabase
    .from('cci_pendencia_resposta')
    .insert({
      pendencia_id: pendenciaId,
      autor_tipo:   autorTipo,
      autor_id:     ehUuid(autorId) ? autorId : null,
      autor_nome:   autorNome || null,
      texto,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ─── Helpers de recorrência ──────────────────────────────────

export const RECORRENCIA_OPCOES = [
  { key: 'nenhuma',     label: 'Sem recorrência',     hint: 'Aparece ao abrir o app até o cliente responder' },
  { key: 'diaria',      label: 'Todos os dias',       hint: 'Reaparece todo dia que o cliente abrir o app' },
  { key: 'dias_semana', label: 'Em dias da semana',   hint: 'Escolha quais dias (seg, ter, qua...)' },
  { key: 'intervalo',   label: 'A cada N dias',       hint: 'Reaparece N dias após a última exibição' },
];

export const DIAS_SEMANA = [
  { v: 0, label: 'Dom' }, { v: 1, label: 'Seg' }, { v: 2, label: 'Ter' },
  { v: 3, label: 'Qua' }, { v: 4, label: 'Qui' }, { v: 5, label: 'Sex' },
  { v: 6, label: 'Sáb' },
];

// Decide se a pendência DEVE aparecer no modal agora dado seu padrão de
// recorrência e a data da última exibição pra esse cliente.
export function deveMostrar(pendencia, ultimaVisualizacaoIso, agora = new Date()) {
  const rec = pendencia.recorrencia;
  if (!rec || rec.tipo === 'nenhuma') {
    // Sem recorrência: aparece (controle de 1x por sessão é via
    // sessionStorage no front, não via BD)
    return true;
  }
  const ultima = ultimaVisualizacaoIso ? new Date(ultimaVisualizacaoIso) : null;
  const mesmaDataDia = (a, b) => a && b && a.toDateString() === b.toDateString();

  if (rec.tipo === 'diaria') {
    return !ultima || !mesmaDataDia(ultima, agora);
  }
  if (rec.tipo === 'dias_semana') {
    const dias = Array.isArray(rec.dias) ? rec.dias : [];
    if (!dias.includes(agora.getDay())) return false;
    return !ultima || !mesmaDataDia(ultima, agora);
  }
  if (rec.tipo === 'intervalo') {
    const dias = Math.max(1, Number(rec.dias) || 1);
    if (!ultima) return true; // 1ª vez
    const diff = (agora.getTime() - ultima.getTime()) / (24 * 60 * 60 * 1000);
    return diff >= dias;
  }
  return true;
}

// Resume a recorrência em texto curto pra UI
export function resumirRecorrencia(rec) {
  if (!rec || rec.tipo === 'nenhuma') return null;
  if (rec.tipo === 'diaria') return 'todos os dias';
  if (rec.tipo === 'dias_semana') {
    const dias = (rec.dias || []).map(v => DIAS_SEMANA.find(d => d.v === v)?.label).filter(Boolean);
    return dias.length ? dias.join(', ') : '—';
  }
  if (rec.tipo === 'intervalo') {
    const n = Number(rec.dias) || 1;
    return n === 1 ? 'todo dia' : `a cada ${n} dias`;
  }
  return null;
}

export function fmtDataHora(iso) {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); }
  catch { return iso; }
}

// A bola está com o cliente? (ninguém respondeu ainda, ou a CCI falou por último)
export const aguardandoCliente = (p) => p?.status === 'aberta' && p?.ultima_resposta_tipo !== 'cliente';

// ─── Cliente ─────────────────────────────────────────────────

// Escopo do usuário cliente logado, a partir da sessão.
// clientesIds = TODAS as empresas vinculadas a ele (não só a ativa).
export function escopoDaSessao(session) {
  return {
    usuarioId:   session?.usuario?.id || null,
    // tem "Pendências" no menu? Sem a permissão, só enxerga as destinadas a ele
    temPagina:   (session?.usuario?.permissoes || []).includes('pendencias'),
    chaveApiId:  session?.chaveApi?.id || null,
    asRedeId:    session?.asRede?.id || null,
    clientesIds: (session?.clientesRede || []).map(c => c.id),
  };
}

// Pendências ABERTAS para esse usuário agora (página e badge do menu):
//   - status = 'aberta'
//   - escopo: rede dele (Webposto ou Autosystem) OU uma das empresas dele
//   - destinada a ele: escolhido como destinatário OU, se tem a permissão
//     `pendencias`, também as enviadas a "todos" (sem lista). Quem NÃO tem a
//     permissão só vê as que a CCI mandou para ele (aviso, notificação e página
//     seguem a mesma regra). No modo demo (id não é uuid) não aparece nenhuma
//     com destinatário.
//   - dentro da janela mostrar_apos / mostrar_ate
export async function listarAbertasCliente({ usuarioId, temPagina = true, chaveApiId, asRedeId, clientesIds = [] }) {
  if (clientesIds.length === 0 && !chaveApiId && !asRedeId) return [];
  if (!temPagina && !ehUuid(usuarioId)) return [];

  const agora = new Date().toISOString();
  const condEscopo = [];
  if (chaveApiId)             condEscopo.push(`chave_api_id.eq.${chaveApiId}`);
  if (asRedeId)               condEscopo.push(`as_rede_id.eq.${asRedeId}`);
  if (clientesIds.length > 0) condEscopo.push(`cliente_id.in.(${clientesIds.join(',')})`);

  let q = supabase
    .from('cci_pendencias')
    .select(`*, anexos:cci_pendencia_anexo ( ${COLS_ANEXO} )`)
    .eq('status', 'aberta')
    .or(condEscopo.join(','))
    .or(`mostrar_apos.is.null,mostrar_apos.lte.${agora}`)
    .or(`mostrar_ate.is.null,mostrar_ate.gte.${agora}`);
  if (!temPagina)             q = q.contains('destinatarios', [usuarioId]);
  else if (ehUuid(usuarioId)) q = q.or(`destinatarios.is.null,destinatarios.cs.{${usuarioId}}`);
  else                        q = q.is('destinatarios', null);
  const { data, error } = await q;
  if (error) throw error;

  const ord = { alta: 0, media: 1, baixa: 2 };
  return (data || []).sort((a, b) =>
    ((ord[a.prioridade] ?? 99) - (ord[b.prioridade] ?? 99))
    || String(b.criada_em).localeCompare(String(a.criada_em)));
}

// Pendências já FINALIZADAS (status='resolvida') do cliente — histórico da
// página de Pendências. Mesmo escopo/destinatários de listarAbertasCliente,
// sem a janela mostrar_apos/mostrar_ate; só as resolvidas nos últimos `dias`.
export async function listarFinalizadasCliente({ usuarioId, chaveApiId, asRedeId, clientesIds = [] }, { dias = 90, limite = 50 } = {}) {
  if (clientesIds.length === 0 && !chaveApiId && !asRedeId) return [];
  const condEscopo = [];
  if (chaveApiId)             condEscopo.push(`chave_api_id.eq.${chaveApiId}`);
  if (asRedeId)               condEscopo.push(`as_rede_id.eq.${asRedeId}`);
  if (clientesIds.length > 0) condEscopo.push(`cliente_id.in.(${clientesIds.join(',')})`);
  const desde = new Date(Date.now() - dias * 86400000).toISOString();

  let q = supabase
    .from('cci_pendencias')
    .select(`*, anexos:cci_pendencia_anexo ( ${COLS_ANEXO} )`)
    .eq('status', 'resolvida')
    .or(condEscopo.join(','))
    .gte('resolvida_em', desde)
    .order('resolvida_em', { ascending: false })
    .limit(limite);
  if (ehUuid(usuarioId)) q = q.or(`destinatarios.is.null,destinatarios.cs.{${usuarioId}}`);
  else                   q = q.is('destinatarios', null);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

export async function contarAbertasCliente(escopo) {
  return (await listarAbertasCliente(escopo)).length;
}

export const temRecorrencia = (p) => !!p?.recorrencia && p.recorrencia.tipo !== 'nenhuma';

// Pendências que o MODAL de abertura do app deve mostrar:
//   - sem recorrência: enquanto a bola está com o cliente (depois que ele
//     responde, só volta se a CCI responder de novo);
//   - com recorrência (lembrete): quando está "na vez" de reaparecer, pela
//     última visualização — independente de já ter resposta.
export async function pendenciasParaModal(escopo) {
  const abertas = await listarAbertasCliente(escopo);
  // Rastreio por (pendência, 1ª empresa do usuário) — como sempre foi
  const clienteIdRastreio = escopo.clientesIds?.[0] || null;
  const recorrentes = abertas.filter(temRecorrencia);
  let mapaUltima = new Map();
  if (clienteIdRastreio && recorrentes.length > 0) {
    const { data: visualizacoes } = await supabase
      .from('cci_pendencia_visualizacao')
      .select('pendencia_id, visualizada_em')
      .eq('cliente_id', clienteIdRastreio)
      .in('pendencia_id', recorrentes.map(p => p.id));
    mapaUltima = new Map((visualizacoes || []).map(v => [v.pendencia_id, v.visualizada_em]));
  }
  return abertas.filter(p => (temRecorrencia(p) ? deveMostrar(p, mapaUltima.get(p.id)) : aguardandoCliente(p)));
}

// Marca pendência como visualizada pelo cliente AGORA. Usado quando o
// cliente abre/fecha o modal de pendências.
export async function registrarVisualizacao({ pendenciaId, clienteId }) {
  if (!pendenciaId || !clienteId) return;
  await supabase
    .from('cci_pendencia_visualizacao')
    .upsert({
      pendencia_id: pendenciaId,
      cliente_id:   clienteId,
      visualizada_em: new Date().toISOString(),
    }, { onConflict: 'pendencia_id,cliente_id' });
}
