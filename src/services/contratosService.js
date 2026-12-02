// CRUD de contratos + conversão de proposta em contrato (rascunho).

import { supabase } from '../lib/supabase';
import { idClausulaPorNome } from '../data/clausulasContrato';
import { buscarProposta } from './propostasService';
import { listarServicos } from './servicosOferecidosService';

export const STATUS_CONTRATO = [
  { key: 'rascunho',  label: 'Rascunho',              cor: 'gray'    },
  { key: 'enviado',   label: 'Enviado p/ assinatura', cor: 'blue'    },
  { key: 'assinado',  label: 'Assinado',              cor: 'emerald' },
  { key: 'ativo',     label: 'Ativo',                 cor: 'violet'  },
  { key: 'cancelado', label: 'Cancelado',             cor: 'rose'    },
];

export const metaStatusContrato = (key) =>
  STATUS_CONTRATO.find(s => s.key === key) || STATUS_CONTRATO[0];

export async function listarContratos({ status } = {}) {
  let q = supabase.from('cci_contratos').select('*').order('created_at', { ascending: false });
  if (Array.isArray(status)) q = q.in('status', status);
  else if (status)           q = q.eq('status', status);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

export async function buscarContrato(id) {
  const { data, error } = await supabase.from('cci_contratos').select('*').eq('id', id).single();
  if (error) throw error;
  return data;
}

// Cria um contrato RASCUNHO (baixo nível). Anexa as cláusulas de serviço
// correspondentes aos itens (por nome).
export async function criarContrato({
  proposta_id = null, cliente_id = null, cliente_nome, cliente_cnpj = null,
  cliente_email = null, titulo, valor_total = 0, observacoes = null, itens = [],
}) {
  const clausulaIds = [];
  for (const it of itens) {
    const cid = idClausulaPorNome(it.nome);
    if (cid && !clausulaIds.includes(cid)) clausulaIds.push(cid);
  }
  const payload = {
    proposta_id, cliente_id, cliente_nome: cliente_nome || 'Cliente', cliente_cnpj, cliente_email,
    titulo: titulo || 'Contrato', valor_total, observacoes, status: 'rascunho',
    conteudo: { itens, clausulaIds, geradoEm: new Date().toISOString() },
  };
  const { data, error } = await supabase.from('cci_contratos').insert(payload).select('id').single();
  if (error) throw error;
  return data;
}

// Valor (e periodicidade) da proposta conforme o modelo: a CONSULTIVA guarda o
// valor em investimento_valor (valor_total = soma dos itens, que ela não tem).
export function valorDaProposta(proposta) {
  if (proposta?.modelo === 'consultiva') {
    return {
      valor: Number(proposta.investimento_valor) || 0,
      periodicidade: proposta.investimento_periodicidade || 'mensal',
    };
  }
  return { valor: Number(proposta?.valor_total) || 0, periodicidade: 'mensal' };
}

// Itens do contrato a partir da proposta. Consultiva não tem itens: o
// investimento vira o item do contrato.
function itensDaProposta(proposta) {
  const { valor, periodicidade } = valorDaProposta(proposta);
  return proposta.modelo === 'consultiva'
    ? (valor > 0 ? [{
        nome: proposta.titulo || 'Serviços de consultoria',
        descricao: proposta.descricao || null,
        periodicidade, tipo_valor: 'fixo', quantidade: 1,
        valor_unitario: valor, valor_total: valor,
      }] : [])
    : (proposta.itens || []);
}

// Cria UM contrato a partir de uma proposta consolidada (sem separação).
export async function criarDeProposta(proposta) {
  const { valor } = valorDaProposta(proposta);
  const itens = itensDaProposta(proposta);
  return criarContrato({
    proposta_id:  proposta.id || null,
    cliente_id:   proposta.cliente_id || null,
    cliente_nome: proposta.cliente_nome || proposta.cliente?.nome || 'Cliente',
    cliente_cnpj: proposta.cliente_cnpj || null,
    cliente_email: proposta.cliente_email || null,
    titulo:       String(proposta.titulo || 'Contrato').replace(/^\s*proposta\b/i, 'Contrato'),
    valor_total:  valor,
    observacoes:  proposta.observacoes || null,
    itens,
  });
}

// Cria UM contrato para uma empresa específica de uma proposta de rede.
export async function criarDeEmpresa(proposta, empresa) {
  const base = String(proposta.titulo || 'Contrato').replace(/^\s*proposta\b/i, 'Contrato').replace(/—\s*rede\b.*/i, '').trim();
  return criarContrato({
    proposta_id:  proposta.id || null,
    cliente_id:   empresa.cliente_id || null,
    cliente_nome: empresa.nome || 'Cliente',
    cliente_cnpj: empresa.cnpj || null,
    titulo:       `${base} — ${empresa.nome}`,
    valor_total:  empresa.total || 0,
    observacoes:  proposta.observacoes || null,
    itens:        empresa.itens || [],
  });
}

// Atualiza os serviços de um contrato RASCUNHO (quadro da cláusula "Dos
// Serviços Contratados"). Recalcula o valor total e as cláusulas de serviço
// (casadas pelo nome do serviço do catálogo).
export async function atualizarServicosContrato(id, itens) {
  const contrato = await buscarContrato(id);
  if (contrato.status !== 'rascunho') throw new Error('Só é possível alterar os serviços de um contrato em rascunho.');
  const limpos = (itens || []).map(it => {
    const fixo = (it.tipo_valor || 'fixo') === 'fixo';
    const qtd = fixo ? 1 : (Number(it.quantidade) || 1);
    const unit = Number(it.valor_unitario) || 0;
    return { ...it, quantidade: qtd, valor_unitario: unit, valor_total: Math.round(unit * qtd * 100) / 100 };
  });
  const clausulaIds = [];
  limpos.forEach(it => {
    const cid = idClausulaPorNome(it.nome);
    if (cid && !clausulaIds.includes(cid)) clausulaIds.push(cid);
  });
  const valor_total = Math.round(limpos.reduce((s, it) => s + it.valor_total, 0) * 100) / 100;
  const conteudo = { ...(contrato.conteudo || {}), itens: limpos, clausulaIds };
  const { error } = await supabase.from('cci_contratos').update({ conteudo, valor_total }).eq('id', id);
  if (error) throw error;
  return { ...contrato, conteudo, valor_total };
}

// "Atualizar rascunho": puxa de novo os serviços e valores da PROPOSTA de
// origem e os parâmetros atuais do CADASTRO de serviços (categoria e
// detalhamento). Regras:
//   - nome, quantidades e valores: da proposta (é o que foi vendido);
//   - categoria: do cadastro (decide, p.ex., a cláusula de DRE/Fluxo);
//   - detalhamento: o editado só neste contrato (descricao_editada) >
//     o do cadastro > o da proposta;
//   - dados da contratante, condições, data, tipo e textos de cláusula
//     editados no contrato são preservados.
// Proposta de rede: usa a empresa da proposta que corresponde a este contrato.
// Sem proposta (ou excluída): só reaplica o cadastro aos itens atuais.
export async function atualizarRascunho(id) {
  const contrato = await buscarContrato(id);
  if (contrato.status !== 'rascunho') throw new Error('Só é possível atualizar um contrato em rascunho.');

  const anteriores = contrato.conteudo?.itens || [];
  let itens = anteriores;
  let valor_total = Number(contrato.valor_total) || 0;
  let daProposta = false;

  if (contrato.proposta_id) {
    let proposta = null;
    try { proposta = await buscarProposta(contrato.proposta_id); } catch { /* proposta excluída */ }
    if (proposta) {
      const empresas = Array.isArray(proposta.empresas) ? proposta.empresas : [];
      if (empresas.length) {
        const so = (s) => String(s || '').replace(/\D/g, '');
        const emp = empresas.find(e => (contrato.cliente_id && e.cliente_id === contrato.cliente_id)
          || (so(contrato.cliente_cnpj) && so(e.cnpj) === so(contrato.cliente_cnpj))
          || String(e.nome || '').trim().toLowerCase() === String(contrato.cliente_nome || '').trim().toLowerCase());
        if (!emp) throw new Error('Não encontrei esta empresa na proposta de rede de origem.');
        itens = emp.itens || [];
        valor_total = Number(emp.total) || 0;
      } else {
        itens = itensDaProposta(proposta);
        valor_total = valorDaProposta(proposta).valor;
      }
      daProposta = true;
    }
  }

  const catalogo = await listarServicos();
  const chaveNome = (n) => String(n || '').trim().toLowerCase();
  const doCatalogo = (it) => catalogo.find(s => (it.servico_id && s.id === it.servico_id)) ||
    catalogo.find(s => chaveNome(s.nome) === chaveNome(it.nome));
  const anterior = (it) => anteriores.find(a => (it.servico_id && a.servico_id === it.servico_id)) ||
    anteriores.find(a => chaveNome(a.nome) === chaveNome(it.nome));

  const novos = itens.map(it => {
    const s = doCatalogo(it);
    const a = anterior(it);
    const editada = a?.descricao_editada;
    return {
      ...it,
      ...(s ? { servico_id: s.id, categoria: s.categoria || null } : {}),
      descricao: editada ? (a.descricao ?? null) : ((s?.descricao || it.descricao) ?? null),
      ...(editada ? { descricao_editada: true } : {}),
    };
  });

  const clausulaIds = [];
  novos.forEach(it => {
    const cid = idClausulaPorNome(it.nome);
    if (cid && !clausulaIds.includes(cid)) clausulaIds.push(cid);
  });
  const conteudo = { ...(contrato.conteudo || {}), itens: novos, clausulaIds };
  const { error } = await supabase.from('cci_contratos').update({ conteudo, valor_total }).eq('id', id);
  if (error) throw error;
  return { contrato: { ...contrato, conteudo, valor_total }, daProposta };
}

// Dados da CONTRATANTE informados no próprio contrato (rascunho): razão social,
// CNPJ, endereço e representante legal. Ficam em conteudo.contratante e têm
// prioridade sobre o cadastro do cliente na montagem do documento.
// `atualizarCliente`: grava também no cadastro do cliente vinculado.
export const CAMPOS_CONTRATANTE = [
  'razao_social', 'cnpj', 'endereco', 'numero', 'complemento', 'bairro', 'cidade', 'estado', 'cep',
  'representante_nome', 'representante_cpf', 'representante_cargo', 'representante_email',
];

export async function atualizarContratante(id, dados, { atualizarCliente = false } = {}) {
  const contrato = await buscarContrato(id);
  if (contrato.status !== 'rascunho') throw new Error('Só é possível alterar os dados de um contrato em rascunho.');
  const limpos = {};
  CAMPOS_CONTRATANTE.forEach(k => {
    const v = dados?.[k];
    limpos[k] = v == null ? null : (String(v).trim() || null);
  });
  if (limpos.estado) limpos.estado = limpos.estado.toUpperCase();

  const conteudo = { ...(contrato.conteudo || {}), contratante: limpos };
  const upd = { conteudo };
  if (limpos.cnpj) upd.cliente_cnpj = limpos.cnpj;
  const { error } = await supabase.from('cci_contratos').update(upd).eq('id', id);
  if (error) throw error;

  if (atualizarCliente && contrato.cliente_id) {
    const { error: e2 } = await supabase.from('clientes').update(limpos).eq('id', contrato.cliente_id);
    if (e2) throw new Error('Contrato salvo, mas falhou ao atualizar o cadastro do cliente: ' + e2.message);
  }
  return { ...contrato, ...upd };
}

// Tipo do contrato (natureza): 'bpo' | 'consultoria' — muda título, preâmbulo
// e a natureza na cláusula do objeto. Só em rascunho.
export async function atualizarTipoContrato(id, tipo) {
  const contrato = await buscarContrato(id);
  if (contrato.status !== 'rascunho') throw new Error('Só é possível alterar o tipo de um contrato em rascunho.');
  const conteudo = { ...(contrato.conteudo || {}), tipo_contrato: tipo || null };
  const { error } = await supabase.from('cci_contratos').update({ conteudo }).eq('id', id);
  if (error) throw error;
  return { ...contrato, conteudo };
}

// Condições DESTE contrato (rascunho): sobrepõem as regras gerais da config da
// empresa só nos campos preenchidos (vazio = usa o padrão). Grupos iguais aos
// de config.regras: vigencia, reajuste, rescisao, entregas, pagamento, foro.
// `data` (YYYY-MM-DD) troca a data do contrato (padrão: data de geração).
export async function atualizarCondicoesContrato(id, { condicoes = {}, data = null } = {}) {
  const contrato = await buscarContrato(id);
  if (contrato.status !== 'rascunho') throw new Error('Só é possível alterar as condições de um contrato em rascunho.');
  const limpas = {};
  Object.entries(condicoes || {}).forEach(([grupo, campos]) => {
    const g = {};
    Object.entries(campos || {}).forEach(([k, v]) => {
      if (typeof v === 'boolean') g[k] = v;
      else if (v != null && String(v).trim() !== '') g[k] = String(v).trim();
    });
    if (Object.keys(g).length) limpas[grupo] = g;
  });
  const conteudo = { ...(contrato.conteudo || {}), condicoes: limpas, dataContrato: data || null };
  const { error } = await supabase.from('cci_contratos').update({ conteudo }).eq('id', id);
  if (error) throw error;
  return { ...contrato, conteudo };
}

// Texto de UMA cláusula só neste contrato (rascunho). `corpo` = blocos da
// cláusula (mesmo formato do catálogo); null = volta ao texto padrão.
export async function atualizarClausulaContrato(id, chave, corpo) {
  const contrato = await buscarContrato(id);
  if (contrato.status !== 'rascunho') throw new Error('Só é possível alterar o texto de um contrato em rascunho.');
  const editadas = { ...(contrato.conteudo?.clausulasEditadas || {}) };
  if (corpo) editadas[chave] = corpo; else delete editadas[chave];
  const conteudo = { ...(contrato.conteudo || {}), clausulasEditadas: editadas };
  const { error } = await supabase.from('cci_contratos').update({ conteudo }).eq('id', id);
  if (error) throw error;
  return { ...contrato, conteudo };
}

// Regras efetivas = regras gerais da config + condições do contrato por cima.
export function mesclarRegras(regrasGerais = {}, condicoes = {}) {
  const out = { ...(regrasGerais || {}) };
  Object.entries(condicoes || {}).forEach(([grupo, campos]) => {
    out[grupo] = { ...(out[grupo] || {}), ...(campos || {}) };
  });
  return out;
}

// Data do contrato por extenso: a escolhida no rascunho ou a de geração.
export function dataContratoExtenso(contrato) {
  const c = contrato?.conteudo || {};
  const d = c.dataContrato ? new Date(c.dataContrato + 'T12:00:00') : new Date(c.geradoEm || Date.now());
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
}

export async function alterarStatus(id, novoStatus) {
  const update = { status: novoStatus };
  const agora = new Date().toISOString();
  if (novoStatus === 'enviado')  update.enviado_em  = agora;
  if (novoStatus === 'assinado') update.assinado_em = agora;
  const { data, error } = await supabase
    .from('cci_contratos').update(update).eq('id', id).select().single();
  if (error) throw error;
  return data;
}

export async function excluirContrato(id) {
  const { error } = await supabase.from('cci_contratos').delete().eq('id', id);
  if (error) throw error;
}
