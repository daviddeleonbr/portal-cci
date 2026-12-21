// Registro de uso do certificado A1 (migration 267, DECISIONS D35): rótulos,
// período e exportação. Puro (sem React/Supabase) para rodar nos testes.

import { paraCsv } from './nfManifestacao';

export const FINALIDADES_USO = {
  ciencia: 'Ciência da Operação (NF-e)',
  confirmacao: 'Confirmação da Operação (NF-e)',
  consulta_xml: 'Consulta do XML na SEFAZ (NF-e)',
  nfse_distribuicao: 'Sincronização de NFS-e (ADN)',
  nfse_pdf: 'Download do DANFSe (NFS-e)',
  nfse_diagnostico: 'Diagnóstico da NFS-e (ADN)',
  cadastro: 'Cadastro do certificado',
  remocao: 'Remoção do certificado',
};

export const RESULTADOS_USO = { ok: 'Concluído', recusado: 'Recusado', erro: 'Erro' };

export const rotuloFinalidade = (f) => FINALIDADES_USO[f] || f || '—';
export const rotuloResultado = (r) => RESULTADOS_USO[r] || r || '—';

/** Quem usou: nome do usuário, "(cliente)" para usuário do portal do cliente, ou automático. */
export function rotuloQuem(r) {
  const nome = String(r?.usuario_nome || '').trim();
  if (r?.usuario_tipo === 'sistema' || (!nome && r?.automatico)) {
    return nome && nome !== 'Sistema' ? `${nome} (automático)` : 'Sistema (automático)';
  }
  if (!nome) return 'Usuário não identificado';
  return r?.usuario_tipo === 'cliente' ? `${nome} (cliente)` : nome;
}

/** "dd/mm/aaaa hh:mm:ss" no horário de Brasília. */
export function dataHoraBrasilia(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).replace(',', '');
}

export const formatarCnpj = (c) => String(c || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

/**
 * Período de datas (YYYY-MM-DD, horário de Brasília, fim inclusivo) em instantes
 * ISO para a consulta: [desde, ateExclusivo). Brasília é UTC-3 (sem horário de verão).
 */
export function intervaloPeriodo(de, ate) {
  const ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  if (!ok(de) || !ok(ate)) throw new Error('Informe o período (data inicial e final).');
  if (de > ate) throw new Error('A data inicial é maior que a final.');
  const fim = new Date(`${ate}T00:00:00-03:00`);
  fim.setUTCDate(fim.getUTCDate() + 1);
  return { desde: new Date(`${de}T00:00:00-03:00`).toISOString(), ateExclusivo: fim.toISOString() };
}

export const COLUNAS_USO = [
  { campo: 'data_hora', titulo: 'Data e hora (Brasília)' },
  { campo: 'finalidade', titulo: 'Finalidade' },
  { campo: 'resultado', titulo: 'Resultado' },
  { campo: 'usuario', titulo: 'Usuário' },
  { campo: 'empresa', titulo: 'Empresa' },
  { campo: 'cnpj', titulo: 'CNPJ' },
  { campo: 'raiz', titulo: 'Raiz do certificado' },
  { campo: 'chave', titulo: 'Chave da nota' },
  { campo: 'detalhe', titulo: 'Detalhe' },
];

/** Linhas planas para tela, CSV e PDF. nomes: Map cliente_id → nome da empresa. */
export function linhasUso(registros, nomes = new Map()) {
  return (registros || []).map((r) => ({
    id: r.id,
    data_hora: dataHoraBrasilia(r.criado_em),
    finalidade: rotuloFinalidade(r.finalidade),
    resultado: rotuloResultado(r.resultado),
    resultado_codigo: r.resultado,
    usuario: rotuloQuem(r),
    empresa: (r.cliente_id && nomes.get(r.cliente_id)) || '',
    cnpj: formatarCnpj(r.cnpj),
    raiz: r.raiz || '',
    chave: r.chave || '',
    detalhe: r.detalhe || '',
  }));
}

/** CSV com BOM (abre no Excel em pt-BR). */
export function csvUso(registros, nomes) {
  return '\uFEFF' + paraCsv(linhasUso(registros, nomes), COLUNAS_USO);
}
