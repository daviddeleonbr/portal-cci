// Granularidades do gráfico de uso da API Quality. O alcance de cada uma é
// decidido no banco (quality_uso_serie, migration 284).
export const GRAOS = [
  { id: 'minuto', rotulo: 'Minutos', nome: 'minuto', alcance: 'Últimos 60 minutos' },
  { id: 'hora', rotulo: 'Horas', nome: 'hora', alcance: 'Últimas 24 horas' },
  { id: 'dia', rotulo: 'Dias', nome: 'dia', alcance: 'Últimos 30 dias' },
  { id: 'semana', rotulo: 'Semanas', nome: 'semana', alcance: 'Últimas 12 semanas (de segunda a domingo)' },
  { id: 'mes', rotulo: 'Meses', nome: 'mês', alcance: 'Últimos 12 meses' },
];

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// `inicio` já vem no horário de Brasília, sem fuso: '2026-12-30T19:05:00'.
// Lido como texto para não depender do fuso do navegador.
export function rotuloPeriodo(inicio, grao, completo = false) {
  const [a, m, d, hh, mm] = String(inicio).split(/[-T: ]/);
  const dia = `${d}/${m}`;
  if (grao === 'mes') return `${MESES[Number(m) - 1]}/${completo ? a : a.slice(2)}`;
  if (grao === 'semana') return completo ? `Semana de ${dia}/${a}` : dia;
  if (grao === 'dia') return completo ? `${dia}/${a}` : dia;
  const hora = `${hh}:${mm}`;
  return completo ? `${dia} às ${hora}` : hora;
}
