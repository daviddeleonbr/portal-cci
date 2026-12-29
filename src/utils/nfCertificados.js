// Certificados A1 organizados por rede (Cadastros › Clientes). O certificado é um
// por raiz de CNPJ e não guarda a rede: ela sai do CNPJ das empresas cadastradas.
// Puro (sem React/Supabase) para rodar nos testes.

export const DIAS_AVISO_VENCIMENTO = 30;

export const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

/** 8 primeiros dígitos do CNPJ; '' se o CNPJ não tem 14 dígitos. */
export function raizDoCnpj(cnpj) {
  const d = String(cnpj || '').replace(/\D/g, '');
  return d.length === 14 ? d.slice(0, 8) : '';
}

/** 'sem' | 'vencido' | 'vencendo' (até 30 dias) | 'valido', com os dias que faltam. */
export function situacaoCertificado(cert, agora = Date.now()) {
  if (!cert) return { chave: 'sem', dias: null };
  const falta = new Date(cert.validade).getTime() - agora;
  const dias = Math.ceil(falta / 864e5);
  if (!(falta > 0)) return { chave: 'vencido', dias };
  return { chave: dias <= DIAS_AVISO_VENCIMENTO ? 'vencendo' : 'valido', dias };
}

const nomeDe = (e) => e?.nome || e?.razao_social || '';
const inativa = (e) => e?.status === 'inativo';

/**
 * Empresas agrupadas por raiz de CNPJ (matriz e filiais dividem o certificado):
 * { grupos: [{ raiz, empresas, certificado, uf }], semCnpj: [empresa] }.
 * Raiz só com empresas inativas aparece apenas se ainda tiver certificado.
 */
export function agruparPorRaiz(empresas = [], certificados = []) {
  const certs = new Map(certificados.map(c => [c.raiz, c]));
  const porRaiz = new Map();
  const semCnpj = [];
  for (const e of empresas) {
    const raiz = raizDoCnpj(e.cnpj);
    if (!raiz) { if (!inativa(e)) semCnpj.push(e); continue; }
    if (!porRaiz.has(raiz)) porRaiz.set(raiz, []);
    porRaiz.get(raiz).push(e);
  }
  const grupos = [...porRaiz.entries()]
    .map(([raiz, lista]) => {
      const ordenadas = [...lista].sort((a, b) => nomeDe(a).localeCompare(nomeDe(b), 'pt-BR'));
      const certificado = certs.get(raiz) || null;
      const uf = [certificado?.uf, ...ordenadas.map(e => String(e.estado || '').trim().toUpperCase())].find(u => UFS.includes(u)) || '';
      return { raiz, empresas: ordenadas, certificado, uf };
    })
    .filter(g => g.certificado || g.empresas.some(e => !inativa(e)))
    .sort((a, b) => nomeDe(a.empresas[0]).localeCompare(nomeDe(b.empresas[0]), 'pt-BR'));
  return { grupos, semCnpj };
}

/** Quantos CNPJs (raízes) em cada situação. */
export function contarSituacoes(grupos = [], agora = Date.now()) {
  const n = { total: grupos.length, valido: 0, vencendo: 0, vencido: 0, sem: 0 };
  for (const g of grupos) n[situacaoCertificado(g.certificado, agora).chave] += 1;
  return n;
}

/** De qual rede é a empresa: 'wb:<id>' | 'as:<id>' | '' (sem rede). */
export const redeDaEmpresa = (c) => (c?.chave_api_id ? `wb:${c.chave_api_id}` : c?.as_rede_id ? `as:${c.as_rede_id}` : '');

/**
 * Resumo de todas as redes: { redes: [{ id, nome, grupos, contagem }], orfaos }.
 * orfaos = certificados cuja raiz não bate com nenhuma empresa cadastrada (ex.: rede excluída).
 */
export function resumoPorRede(clientes = [], redesAutosystem = [], certificados = [], agora = Date.now()) {
  const nomesAs = new Map(redesAutosystem.map(r => [r.id, r.nome]));
  const porRede = new Map();
  for (const c of clientes) {
    const id = redeDaEmpresa(c);
    if (!porRede.has(id)) {
      porRede.set(id, { id, nome: !id ? 'Sem rede' : (c.chave_api_id ? c.chaves_api?.nome : nomesAs.get(c.as_rede_id)) || 'Rede', empresas: [] });
    }
    porRede.get(id).empresas.push(c);
  }
  const redes = [...porRede.values()]
    .map(({ id, nome, empresas }) => {
      const { grupos } = agruparPorRaiz(empresas, certificados);
      return { id, nome, grupos, contagem: contarSituacoes(grupos, agora) };
    })
    .filter(r => r.grupos.length)
    .sort((a, b) => (!a.id ? 1 : !b.id ? -1 : a.nome.localeCompare(b.nome, 'pt-BR')));
  const raizes = new Set(clientes.map(c => raizDoCnpj(c.cnpj)).filter(Boolean));
  return { redes, orfaos: certificados.filter(c => !raizes.has(c.raiz)) };
}

/**
 * O arquivo enviado era de outra raiz? (só se sabe depois que o servidor o abre).
 * Devolve null se é da raiz esperada, ou o nome da empresa a que ele pertence
 * ('' quando não é de nenhuma empresa cadastrada).
 */
export function certificadoDeOutraEmpresa(raizEsperada, raizSalva, clientes = []) {
  if (!raizSalva || raizEsperada === raizSalva) return null;
  return nomeDe(clientes.find(c => raizDoCnpj(c.cnpj) === raizSalva));
}
