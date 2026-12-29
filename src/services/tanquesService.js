// Tanques de combustível da unidade, no mesmo formato para os dois ERPs:
//   [{ codigo, nome, capacidade, produto: { id, ...campos que a busca de produto usa } }]
// Webposto: TANQUE + PRODUTO da Quality. Autosystem: Edge autosystem-tanques.
import * as qualityApi from './qualityApiService';
import * as mapService from './mapeamentoService';
import { listarTanquesAutosystem } from './autosystemService';

const memoria = new Map();   // só Autosystem (a Quality já tem o cache dela)
const VALIDADE_MS = 10 * 60 * 1000;

// empresaCodigo = o do cadastro do cliente (clientes.empresa_codigo).
export async function listarTanques({ origem, chaveApiId, redeId, empresaCodigo }) {
  if (empresaCodigo == null || empresaCodigo === '') return [];
  if (origem === 'autosystem') {
    const chave = `${redeId}|${empresaCodigo}`;
    const guardado = memoria.get(chave);
    if (guardado && guardado.ate > Date.now()) return guardado.tanques;
    const tanques = (await listarTanquesAutosystem(redeId, empresaCodigo)).map(t => ({
      codigo: t.codigo ?? t.grid, nome: t.nome, capacidade: t.capacidade,
      produto: { id: t.produto, grid: t.produto, codigo: t.produto_codigo, nome: t.produto_nome, codigo_barra: t.produto_codigo_barra || '' },
    }));
    memoria.set(chave, { tanques, ate: Date.now() + VALIDADE_MS });
    return tanques;
  }
  const chave = (await mapService.listarChavesApi()).find(c => c.id === chaveApiId)?.chave;
  if (!chave) throw new Error('Chave API não encontrada');
  const [tanques, produtos] = await Promise.all([
    qualityApi.buscarTanques(chave, empresaCodigo),
    qualityApi.buscarProdutos(chave),
  ]);
  const porCodigo = new Map((produtos || []).map(p => [String(idProdutoWebposto(p)), p]));
  return tanques.map(t => {
    const p = porCodigo.get(String(t.produtoCodigo));
    return {
      codigo: t.tanqueCodigo,
      nome: String(t.name || t.nome || '').trim() || `Tanque ${t.tanqueCodigo}`,
      capacidade: t.capacidade ?? null,
      produto: p ? { ...qualityApi.produtoComCodigos(p), id: t.produtoCodigo } : null,
    };
  });
}

const idProdutoWebposto = (p) => p?.produtoCodigo ?? p?.codigo;

// ID do produto no ERP, a mesma chave de `tanque.produto.id`.
export const idDoProduto = (p, origem) => (origem === 'autosystem' ? p?.grid : idProdutoWebposto(p));
