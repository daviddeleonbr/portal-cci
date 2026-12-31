// Regras puras da Manifestação de Notas (fila, detalhe e conferência do cliente).

// Como estava a conferência do cliente quando a nota foi lançada
// (nf_manifestacao.lancada_conferencia — migration 261).
export const CONFERENCIA_CURTA = {
  conferida: 'conferida',
  incompleta: 'conferência incompleta',
  sem: 'sem conferência',
};

// ─── Validade do item (migration 262) ─────────────────────────
// Padrão DD/MM/AA (aceita o ano com 4 dígitos). Devolve 'YYYY-MM-DD', '' (vazio) ou null (inválido).
export function validadeParaData(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return '';
  const p = t.split(/[/.-]/).map(x => x.trim());
  if (p.some(x => !/^\d+$/.test(x))) return null;
  if (p.length !== 3 || ![2, 4].includes(p[2].length)) return null;
  const [d, m] = p.map(Number);
  let a = Number(p[2]);
  if (a < 100) a += 2000;
  if (m < 1 || m > 12 || a < 2000 || a > 2099) return null;
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  if (d < 1 || d > ultimo) return null;
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// 'YYYY-MM-DD' → 'DD/MM/AA' (campo e exibição).
export function dataParaValidade(iso) {
  const m = String(iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : '';
}

// 'YYYY-MM-DD' → 'DD/MM/AAAA' (datas da nota na exportação).
function dataCompleta(iso) {
  const m = String(iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

// Digitação só com números: põe as barras. Colou o ano com 4 dígitos, fica com 2.
export function mascaraValidade(texto) {
  let d = String(texto ?? '').replace(/(^|\D)(\d)(?=[/.-])/g, '$10$2').replace(/\D/g, '');
  if (d.length === 8 && d.slice(4, 6) === '20') d = d.slice(0, 4) + d.slice(6);
  return d.slice(0, 6).replace(/^(\d{2})(\d{1,2})(\d*)$/, (_, dia, mes, ano) => `${dia}/${mes}${ano ? `/${ano}` : ''}`);
}

// Opcional: vazia vale; digitada pela metade ou errada, não.
export const validadeOk = (texto) => validadeParaData(texto) !== null;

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
    emissao: dataCompleta(n?.data_emissao),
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

// ─── Prazo legal de manifestação (alerta de 5 dias; migration 268, D36) ─────
// Prazo geral do Ajuste SINIEF 7/2005, cláusula 15ª-C (redação do Ajuste SINIEF
// 14/2026, desde 01/06/2026): 90 dias da autorização da NF-e — aqui contados da
// data de emissão. Depois disso o silêncio vale como Confirmação da Operação.
// NF-e de combustível de fornecedor marcado na rede (Anexo II, migration 269, D37):
// 20 dias (interna) ou 35 (interestadual) — o prazo vem do banco
// (nf_prazos_manifestacao) e é passado em `info`.
export const PRAZO_MANIFESTACAO_DIAS = 90;
export const ALERTA_PRAZO_DIAS = 5;
// Notas ainda com o cliente (o recebimento não foi confirmado à CCI).
export const STATUS_COM_CLIENTE = ['pendente', 'em_preenchimento', 'devolvida'];

const diaUtc = (iso) => {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return isNaN(t) ? null : t;
};

/** Fim do prazo (YYYY-MM-DD) e dias que faltam a partir de hoje (negativo = vencido). */
export function prazoManifestacao(dataEmissao, hojeIso, prazoDias = PRAZO_MANIFESTACAO_DIAS) {
  const em = diaUtc(dataEmissao);
  const hoje = diaUtc(hojeIso);
  if (em == null || hoje == null) return null;
  const fim = em + (Number(prazoDias) > 0 ? Number(prazoDias) : PRAZO_MANIFESTACAO_DIAS) * 864e5;
  return { prazo: new Date(fim).toISOString().slice(0, 10), dias: Math.round((fim - hoje) / 864e5) };
}

/**
 * Alerta da nota na lista do cliente: só nota ainda com o cliente, sem
 * manifestação registrada no ERP, faltando até ALERTA_PRAZO_DIAS dias (ou vencida).
 * info (opcional): { prazo_dias, combustivel } calculado pelo banco.
 */
export function alertaPrazoManifestacao(nota, hojeIso, info = null) {
  if (!STATUS_COM_CLIENTE.includes(nota?.status_portal)) return null;
  if (Number(nota?.situacao_manifestacao) > 0) return null;
  const p = prazoManifestacao(nota?.data_emissao, hojeIso, info?.prazo_dias);
  if (!p || p.dias > ALERTA_PRAZO_DIAS) return null;
  const dm = p.prazo.slice(8, 10) + '/' + p.prazo.slice(5, 7);
  const oque = info?.combustivel ? 'Prazo de manifestação (combustível)' : 'Prazo de manifestação';
  const texto = p.dias < 0 ? `${oque} venceu em ${dm}`
    : p.dias === 0 ? `${oque} vence hoje`
    : p.dias === 1 ? `${oque} vence amanhã`
    : `${oque} vence em ${p.dias} dias (${dm})`;
  return { ...p, vencido: p.dias < 0, urgente: p.dias <= 1, combustivel: !!info?.combustivel, texto };
}

// Nome que parece de distribuidora de combustível (só sugere; quem marca é a CCI).
const PALAVRAS_DISTRIBUIDORA = /distribuidora|distrib\.|petr[oó]le|combust[ií]ve|derivados|\braizen\b|\bipiranga\b|\bvibra\b|\bbr distribuidora|\bshell\b|\bpetrobras\b|\bale\s+combust|\btrr\b/i;
export function pareceDistribuidora(nome) {
  return PALAVRAS_DISTRIBUIDORA.test(String(nome || ''));
}
