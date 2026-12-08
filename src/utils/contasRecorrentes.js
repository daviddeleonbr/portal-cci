// Contas recorrentes do BPO › Contas a pagar (migration 256): lembretes da CCI para
// LANÇAR no sistema do cliente as contas que se repetem. Regra das datas = a das
// rotinas das Tarefas (recorrenciaNoDia; no banco: bpo_cp_recorrente_no_dia).
//
// Ocorrência = (conta, data). Situação:
//   lancado     → marcada "Lançado no sistema" (daí segue como título do ERP)
//   nao_havera  → marcada "Não haverá" naquele período
//   pendente    → sem marcação; "atrasada" se a data já passou
// O lembrete começa `antecedencia_dias` antes da data (lembrarDe).
import { recorrenciaNoDia, descreverRecorrencia, DIAS_SEMANA } from './tarefas';
import { vencimentoEfetivoIso } from './diasUteis';

export const FREQ_RECORRENTE = [
  { k: 'dias_mes', rot: 'Dias do mês' },
  { k: 'dias_semana', rot: 'Dias da semana' },
  { k: 'dias_ano', rot: 'Datas no ano' },
];
export { DIAS_SEMANA, descreverRecorrencia };

const paraData = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const somarDias = (ymd, n) => { const d = paraData(ymd); d.setDate(d.getDate() + n); return iso(d); };

// Datas (YYYY-MM-DD) da conta entre de e ate (inclusive), respeitando o início.
export function datasDaConta(r, de, ate) {
  const out = [];
  const inicio = r.inicio && r.inicio > de ? r.inicio : de;
  for (let d = inicio, i = 0; d <= ate && i < 800; d = somarDias(d, 1), i++) {
    if (recorrenciaNoDia(r, paraData(d))) out.push(d);
  }
  return out;
}

// Ocorrências de várias contas no período, com a situação.
// lancamentos: linhas de bpo_cp_recorrente_lancamentos (recorrente_id, vencimento, situacao…)
// Contas inativas não geram ocorrência nova, mas as já marcadas continuam aparecendo.
export function montarOcorrencias(recorrentes = [], lancamentos = [], de, ate, hoje) {
  const marc = new Map(lancamentos.map(l => [`${l.recorrente_id}|${l.vencimento}`, l]));
  const out = [];
  recorrentes.forEach(r => {
    const datas = new Set(r.ativo === false ? [] : datasDaConta(r, de, ate));
    lancamentos.forEach(l => { if (l.recorrente_id === r.id && l.vencimento >= de && l.vencimento <= ate) datas.add(l.vencimento); });
    datas.forEach(data => {
      const l = marc.get(`${r.id}|${data}`) || null;
      const situacao = l ? l.situacao : 'pendente';
      out.push({
        chave: `${r.id}|${data}`,
        recorrente: r,
        clienteId: r.cliente_id,
        data,
        vencimentoEfetivo: vencimentoEfetivoIso(data),
        lembrarDe: somarDias(data, -(Number(r.antecedencia_dias) || 0)),
        situacao,
        marcacao: l,
        atrasada: situacao === 'pendente' && data < hoje,
        valor: l?.valor != null ? Number(l.valor) : (r.valor_previsto != null ? Number(r.valor_previsto) : null),
      });
    });
  });
  return out.sort((a, b) => a.data.localeCompare(b.data) || String(a.recorrente.descricao).localeCompare(String(b.recorrente.descricao)));
}

// Lembretes que valem num dia: pendentes cujo aviso já começou até esse dia
// (inclui as atrasadas — continuam lembrando até alguém marcar).
export function lembretesDoDia(ocorrencias, dia) {
  return ocorrencias.filter(o => o.situacao === 'pendente' && o.lembrarDe <= dia);
}

// Validação do cadastro (espelha os CHECKs da migration 256). Devolve a mensagem ou null.
export function validarRecorrente(r) {
  if (!r.cliente_id) return 'Escolha a empresa.';
  const desc = String(r.descricao || '').trim();
  if (!desc) return 'Informe a descrição.';
  if (desc.length > 200) return 'Descrição com no máximo 200 caracteres.';
  if (r.fornecedor && String(r.fornecedor).length > 200) return 'Fornecedor com no máximo 200 caracteres.';
  if (r.valor_previsto != null && r.valor_previsto !== '' && !(Number(r.valor_previsto) >= 0)) return 'Valor previsto inválido.';
  if (r.frequencia === 'dias_mes' && !(r.dias_mes || []).length) return 'Escolha ao menos um dia do mês.';
  if (r.frequencia === 'dias_semana' && !(r.dias_semana || []).length) return 'Escolha ao menos um dia da semana.';
  if (r.frequencia === 'dias_ano') {
    if (!(r.dias_ano || []).length) return 'Informe ao menos uma data no ano.';
    if ((r.dias_ano || []).some(x => !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(x))) return 'Data no ano inválida (use dia/mês).';
  }
  const ant = Number(r.antecedencia_dias);
  if (!Number.isInteger(ant) || ant < 0 || ant > 31) return 'Antecedência entre 0 e 31 dias.';
  if (r.observacao && String(r.observacao).length > 500) return 'Observação com no máximo 500 caracteres.';
  return null;
}

// Quantos dias para trás uma ocorrência não lançada continua cobrando (atrasadas).
export const DIAS_ATRASO_LEMBRAR = 180;

// Faixa de datas que o painel precisa: o mês aberto + ~6 meses para trás (atrasadas)
// + 2 meses para frente (lembretes com antecedência).
export function faixaRecorrentes(mes, hoje) {
  const [y, m] = mes.split('-').map(Number);
  const fimMes = `${mes}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
  const de = [somarDias(`${hoje.slice(0, 7)}-01`, -DIAS_ATRASO_LEMBRAR), `${mes}-01`].sort()[0];
  const ate = [somarDias(hoje, 62), fimMes].sort().reverse()[0];
  return { de, ate };
}
