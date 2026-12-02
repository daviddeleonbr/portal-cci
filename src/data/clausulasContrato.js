// Legado: `conteudo.clausulaIds` gravado no contrato a partir do NOME dos itens.
// A seleção real de cláusulas é feita pelo motor (src/lib/contratos/motor.js —
// NOME_PARA_CHAVE / contrato_meta.clausula_chaves) a partir do catálogo
// cci_clausulas; os textos de serviço vivem lá (semente: clausulasSeed.js).
// Os antigos textos descritivos (apresentação, benefícios…) foram removidos:
// eram material de proposta, não de contrato.

export function idClausulaPorNome(nome) {
  const n = (nome || '').toLowerCase();
  if (n.includes('nota') && !n.includes('fatur')) return 'lancamento_notas';
  if (n.includes('bancár') || n.includes('bancar')) return 'conciliacao_bancaria';
  return null;
}
