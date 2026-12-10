// Regras puras da Manifestação de Notas (fila, detalhe e conferência do cliente).

// Como estava a conferência do cliente quando a nota foi lançada
// (nf_manifestacao.lancada_conferencia — migration 261).
export const CONFERENCIA_CURTA = {
  conferida: 'conferida',
  incompleta: 'conferência incompleta',
  sem: 'sem conferência',
};

// ─── Validade do item (migration 262) ─────────────────────────
// O cliente digita como vem na embalagem: DD/MM/AA(AA) ou só MM/AA(AA).
// Só mês/ano → último dia do mês. Devolve 'YYYY-MM-DD', '' (vazio) ou null (inválido).
export function validadeParaData(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return '';
  const p = t.split(/[/.-]/).map(x => x.trim());
  if (p.some(x => !/^\d+$/.test(x))) return null;
  let d, m, a;
  if (p.length === 3) [d, m, a] = p.map(Number);
  else if (p.length === 2) [m, a] = p.map(Number);
  else return null;
  if (a < 100) a += 2000;
  if (m < 1 || m > 12 || a < 2000 || a > 2099) return null;
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  if (d == null) d = ultimo;
  if (d < 1 || d > ultimo) return null;
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// 'YYYY-MM-DD' → 'DD/MM/AAAA' (para o campo de texto).
export function dataParaValidade(iso) {
  const m = String(iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

// ─── Fila da CCI (migration 262) ─────────────────────────────
// Em que aba da fila a nota entra.
export function abaDaNota(n) {
  if (!n) return null;
  if (n.status_portal === 'pendente' || n.status_portal === 'em_preenchimento') return 'cobrar';
  if (n.status_portal === 'enviada') return n.lancamento_iniciado_por ? 'em_lancamento' : 'aguardando';
  if (n.status_portal === 'lancada') return 'lancada';
  if (n.status_portal === 'devolvida') return 'devolvida';
  return null;
}

// Lançada à mão pela CCI, mas a sincronização não achou a entrada no ERP.
export const lancadaSemEntradaNoErp = (n) =>
  n?.status_portal === 'lancada' && n.lancada_origem === 'manual' && n.lancada_erp === false;

// Linhas de texto para exportar a fila (CSV/PDF).
export function linhaExportacao(n, { numero, serie, rede } = {}) {
  return {
    rede: rede || '',
    empresa: n?.cliente?.nome || '',
    fornecedor: n?.razao_social_fornecedor || '',
    cnpj_fornecedor: n?.cnpj_fornecedor || '',
    numero: numero != null ? String(numero) : '',
    serie: serie != null ? String(serie) : '',
    emissao: dataParaValidade(n?.data_emissao),
    valor: Number(n?.valor || 0),
    situacao: n?.status_portal || '',
    lancando: n?.lancamento_iniciado_por_nome || '',
    chave: n?.chave_documento || '',
  };
}

// CSV com ";" e vírgula decimal (abre direto no Excel em pt-BR).
export function paraCsv(linhas, colunas) {
  const esc = (v) => {
    const s = typeof v === 'number' ? v.toFixed(2).replace('.', ',') : String(v ?? '');
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const cab = colunas.map(c => esc(c.titulo)).join(';');
  const corpo = linhas.map(l => colunas.map(c => esc(l[c.campo])).join(';'));
  return [cab, ...corpo].join('\r\n');
}
