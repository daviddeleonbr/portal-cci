// Etiquetas das NFS-e (migration 270): filtro da lista da aba Serviços.
// filtro: ''            todas
//         'sem'         nenhuma etiqueta
//         'com:<id>'    com a etiqueta
//         'nao:<id>'    sem a etiqueta (ex.: ainda não "Lançado no sistema")
// mapa: Map(documento_id → Set(etiqueta_id))

// Cores do catálogo (nfse_etiqueta.cor) → classes do chip e do ponto
export const CORES_ETIQUETA = {
  verde: { rot: 'Verde', chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200', ponto: 'bg-emerald-500' },
  ambar: { rot: 'Âmbar', chip: 'bg-amber-50 text-amber-800 ring-amber-200', ponto: 'bg-amber-500' },
  azul: { rot: 'Azul', chip: 'bg-blue-50 text-blue-800 ring-blue-200', ponto: 'bg-blue-500' },
  vermelho: { rot: 'Vermelho', chip: 'bg-red-50 text-red-700 ring-red-200', ponto: 'bg-red-500' },
  roxo: { rot: 'Roxo', chip: 'bg-violet-50 text-violet-800 ring-violet-200', ponto: 'bg-violet-500' },
  laranja: { rot: 'Laranja', chip: 'bg-orange-50 text-orange-800 ring-orange-200', ponto: 'bg-orange-500' },
  turquesa: { rot: 'Turquesa', chip: 'bg-teal-50 text-teal-800 ring-teal-200', ponto: 'bg-teal-500' },
  cinza: { rot: 'Cinza', chip: 'bg-gray-100 text-gray-700 ring-gray-200', ponto: 'bg-gray-400' },
};

export function filtrarPorEtiqueta(notas, mapa, filtro) {
  if (!filtro) return notas;
  const de = (n) => mapa.get(n.id);
  if (filtro === 'sem') return notas.filter(n => !de(n)?.size);
  const [modo, id] = filtro.split(':');
  if (!id) return notas;
  if (modo === 'com') return notas.filter(n => de(n)?.has(id));
  if (modo === 'nao') return notas.filter(n => !de(n)?.has(id));
  return notas;
}

// Liga/desliga uma etiqueta numa cópia do mapa (atualização otimista da tela)
export function alternarNoMapa(mapa, documentoId, etiquetaId, ligar) {
  const novo = new Map(mapa);
  const atual = new Set(novo.get(documentoId) || []);
  if (ligar) atual.add(etiquetaId); else atual.delete(etiquetaId);
  if (atual.size) novo.set(documentoId, atual); else novo.delete(documentoId);
  return novo;
}
