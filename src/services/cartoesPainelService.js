// Consultoria › Análise de cartões › Painel.
//   Em aberto (ao vivo): Webposto pela Quality (CARTAO pendentes, filtrado pelo
//     vencimento); Autosystem pela Edge autosystem-cartoes-abertos (já somado).
//   Liquidados (banco): RPC cci_cartao_painel_liquidados; importação pela Edge
//     cartoes-sync-liquidados (migration 259).
// Modelos e agregações em utils/cartoesPainel.
import { supabase } from '../lib/supabase';
import * as qualityApi from './qualityApiService';
import * as autosystemService from './autosystemService';
import { listarPorRede as listarAdministradoras } from './clienteAdministradorasService';
import { abertosWebposto } from '../utils/cartoesPainel';
import { hojeBR } from '../utils/dataBR';

// Vencidos considerados "em atraso": há empresa que nunca deu baixa nos cartões
// (dezenas de milhares de pendentes desde 2024) — mesma janela do BPO.
export const DIAS_VENCIDOS = 90;
const DIAS_FUTUROS = 400;

async function erroFn(error, padrao) {
  let msg = error?.message || padrao;
  try {
    const body = typeof error?.context?.json === 'function' ? await error.context.json() : null;
    if (body?.detail || body?.error) msg = body.detail || body.error;
  } catch { /* mantém a mensagem */ }
  return new Error(msg);
}

// Cadastro que define o tipo de cada cartão (modalidade/frota) e, no Autosystem,
// quais contas são de cartão.
export async function carregarCadastro({ tipo, redeId }) {
  if (tipo === 'webposto') {
    const administradoras = await listarAdministradoras(redeId);
    return { administradoras, contasCartao: [], contasCategoria: [] };
  }
  const [contasCartao, categorias] = await Promise.all([
    autosystemService.listarContasCartaoRede(redeId),
    autosystemService.listarContasCategorizadasRede(redeId),
  ]);
  return {
    administradoras: [],
    contasCartao,
    contasCategoria: (categorias || []).filter(c => c.categoria === 'cartao_pix').map(c => String(c.codigo)),
  };
}

// Em aberto → { vencer, atraso, detalhe, detalheTruncado } (formato de agregarAbertos).
export async function carregarAbertos({ tipo, redeId, chave, empresas, contasCategoria = [] }) {
  const hoje = hojeBR();
  const codigos = empresas.map(e => Number(e.empresa_codigo));
  if (tipo === 'autosystem') {
    if (!contasCategoria.length) {
      throw new Error('Nenhuma conta desta rede está classificada como Cartão/PIX. Classifique as contas em Parâmetros.');
    }
    const { data, error } = await supabase.functions.invoke('autosystem-cartoes-abertos', {
      body: { rede_id: redeId, empresa_codigos: codigos, contas_cartao: contasCategoria, hoje, dias_vencidos: DIAS_VENCIDOS, dias_futuros: DIAS_FUTUROS },
    });
    if (error) throw await erroFn(error, 'Falha ao buscar os cartões em aberto');
    if (data?.error) throw new Error(data.detail || data.error);
    const mapear = (l) => (l || []).map(x => ({ ...x, cartao: String(x.conta), nome: x.conta_nome }));
    return { vencer: mapear(data.vencer), atraso: mapear(data.atraso), detalhe: mapear(data.detalhe), detalheTruncado: !!data.detalhe_truncado };
  }
  if (!chave) throw new Error('Chave da API não encontrada para esta rede.');
  // Uma empresa por vez na Quality (filtra por empresaCodigo); vencidos e futuros
  // em duas janelas pelo VENCIMENTO.
  const f = { apenasPendente: true, dataFiltro: 'VENCIMENTO' };
  const titulos = [];
  for (const cod of codigos) {
    const [futuros, vencidos] = await Promise.all([
      qualityApi.buscarCartoes(chave, { ...f, empresaCodigo: cod, dataInicial: hoje, dataFinal: hojeBR(DIAS_FUTUROS) }),
      qualityApi.buscarCartoes(chave, { ...f, empresaCodigo: cod, dataInicial: hojeBR(-DIAS_VENCIDOS), dataFinal: hojeBR(-1) }),
    ]);
    // A API às vezes devolve outra empresa: fica só a pedida.
    for (const c of [...(futuros || []), ...(vencidos || [])]) {
      if (c.empresaCodigo != null && Number(c.empresaCodigo) !== cod) continue;
      titulos.push({ ...c, empresaCodigo: cod });
    }
  }
  return abertosWebposto(titulos, hoje);
}

// Liquidados do mês (por dia × cartão), 12 meses (por mês × cartão) e meses importados.
export async function lerLiquidados({ tipo, redeId, empresas, mes }) {
  const { data, error } = await supabase.rpc('cci_cartao_painel_liquidados', {
    p_chave_api_id: tipo === 'webposto' ? redeId : null,
    p_as_rede_id: tipo === 'autosystem' ? redeId : null,
    p_empresas: empresas.map(e => Number(e.empresa_codigo)),
    p_mes: mes,
  });
  if (error) throw error;
  return { dias: data?.dias || [], meses: data?.meses || [], importados: data?.importados || [] };
}

// Importa [de, ate] (até ~4 meses por chamada) para o banco.
export async function importarLiquidados({ tipo, redeId, empresas, de, ate }) {
  const { data, error } = await supabase.functions.invoke('cartoes-sync-liquidados', {
    body: {
      [tipo === 'webposto' ? 'chave_api_id' : 'as_rede_id']: redeId,
      empresa_codigos: empresas.map(e => Number(e.empresa_codigo)),
      data_de: de, data_ate: ate, origem: 'painel',
    },
  });
  if (error) throw await erroFn(error, 'Falha ao importar os cartões liquidados');
  if (data?.error) throw new Error(data.detail || data.error);
  return data;
}
