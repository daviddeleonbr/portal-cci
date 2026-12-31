// Regras puras da fila da CCI (Manifestação de Notas): tempo de espera, prazo legal
// de cada nota e o resumo por rede/empresa.

import { ALERTA_PRAZO_DIAS, PRAZO_MANIFESTACAO_DIAS, abaDaNota, lancadaSemEntradaNoErp, prazoManifestacao } from './nfManifestacao';

const diaBR = (d) => d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
export const hojeBR = (agora = Date.now()) => diaBR(new Date(agora));

// 'as:<id>' | 'wp:<id>' | '' a partir do cliente (empresa).
export const chaveRedeDe = (c) => (c?.as_rede_id ? `as:${c.as_rede_id}` : c?.chave_api_id ? `wp:${c.chave_api_id}` : '');

// ─── Tempo de espera ─────────────────────────────────────────
// Horas no mesmo dia; depois, dias de calendário (Brasília).
// nivel: 'hoje' (0 dia) | 'atencao' (1–2) | 'atrasada' (3 ou mais).
export function esperaDesde(iso, agora = Date.now()) {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d)) return null;
  const dias = Math.max(0, Math.round((Date.parse(diaBR(new Date(agora))) - Date.parse(diaBR(d))) / 864e5));
  if (dias === 0) {
    const min = Math.max(0, Math.floor((agora - d.getTime()) / 6e4));
    return { dias, nivel: 'hoje', texto: min < 1 ? 'agora' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h` };
  }
  return { dias, nivel: dias >= 3 ? 'atrasada' : 'atencao', texto: dias === 1 ? '1 dia' : `${dias} dias` };
}

// ─── Prazo legal (mesma regra de nf_prazo_manifestacao_dias, migration 269) ──
const UF_IBGE = {
  RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22, CE: 23, RN: 24, PB: 25, PE: 26, AL: 27,
  SE: 28, BA: 29, MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42, RS: 43, MS: 50, MT: 51, GO: 52, DF: 53,
};
const digitos = (v) => String(v ?? '').replace(/\D/g, '');

// Fornecedores de combustível de todas as redes → Set 'as:<id>|<raiz>'.
export const conjuntoCombustivel = (lista) =>
  new Set((lista || []).map(f => `${chaveRedeDe(f)}|${f.cnpj_raiz}`));

// Combustível: 20 dias no mesmo estado (ou estado desconhecido), 35 de outro; o resto, 90.
export function prazoDiasDaNota(nota, combustiveis) {
  const raiz = digitos(nota?.cnpj_fornecedor).slice(0, 8);
  if (!raiz || !combustiveis?.has(`${chaveRedeDe(nota?.cliente)}|${raiz}`)) return PRAZO_MANIFESTACAO_DIAS;
  const ufEmpresa = UF_IBGE[String(nota?.cliente?.estado || '').trim().toUpperCase()];
  const chave = digitos(nota?.chave_documento);
  return ufEmpresa && chave.length >= 2 && Number(chave.slice(0, 2)) !== ufEmpresa ? 35 : 20;
}

export const jaManifestada = (nota) => Number(nota?.situacao_manifestacao) > 0 || !!nota?.sefaz?.confirmacao_em;

// Prazo já calculado → como mostrar. nivel: 'vencido' | 'urgente' (até 1 dia) | 'perto' (até 5) | 'ok'.
export function descreverPrazo(p, prazoDias) {
  if (!p) return null;
  const dm = `${p.prazo.slice(8, 10)}/${p.prazo.slice(5, 7)}`;
  const nivel = p.dias < 0 ? 'vencido' : p.dias <= 1 ? 'urgente' : p.dias <= ALERTA_PRAZO_DIAS ? 'perto' : 'ok';
  const falta = p.dias < 0 ? 'prazo vencido'
    : p.dias === 0 ? 'vence hoje'
    : p.dias === 1 ? 'vence amanhã'
    : `faltam ${p.dias} dias`;
  return { ...p, nivel, falta, titulo: `${p.dias < 0 ? 'Venceu em' : 'Manifestar até'} ${dm}`, combustivel: prazoDias < PRAZO_MANIFESTACAO_DIAS, prazoDias };
}

// Só nota em aberto e sem manifestação tem prazo correndo (mesmo critério do aviso diário).
export function prazoDaNota(nota, combustiveis, hojeIso) {
  if (!nota || nota.status_portal === 'lancada' || jaManifestada(nota)) return null;
  const prazoDias = prazoDiasDaNota(nota, combustiveis);
  return descreverPrazo(prazoManifestacao(nota.data_emissao, hojeIso, prazoDias), prazoDias);
}

// ─── Filas ───────────────────────────────────────────────────
// Para cobrar só interessa quem ainda não tem manifestação.
const naCobranca = (n) => abaDaNota(n) === 'cobrar' && Number(n.situacao_manifestacao) === 0;
// Prazo correndo de uma nota que está em alguma fila de trabalho.
const comPrazo = (n) => !!n.prazoInfo && (abaDaNota(n) !== 'cobrar' || naCobranca(n));
export const prazoAcabando = (n) => comPrazo(n) && n.prazoInfo.dias >= 0 && n.prazoInfo.dias <= ALERTA_PRAZO_DIAS;
export const prazoVencido = (n) => comPrazo(n) && n.prazoInfo.dias < 0;

export function notaNaFila(n, fila) {
  if (fila === 'prazo') return prazoAcabando(n);
  if (fila === 'vencidas') return prazoVencido(n);
  if (fila === 'sem_erp') return lancadaSemEntradaNoErp(n);
  if (fila === 'cobrar') return naCobranca(n);
  return abaDaNota(n) === fila;
}

const FILAS = ['aguardando', 'em_lancamento', 'devolvida', 'cobrar', 'sem_erp', 'lancada', 'prazo', 'vencidas'];
const maisAntiga = (a, b) => (!a ? b : !b ? a : Date.parse(b) < Date.parse(a) ? b : a) || null;

// Números dos cartões.
export function resumoFila(notas, usuarioId) {
  const r = { ...Object.fromEntries(FILAS.map(f => [f, 0])), comVoce: 0, maisAntiga: null };
  for (const n of notas) {
    for (const f of FILAS) if (notaNaFila(n, f)) r[f]++;
    const aba = abaDaNota(n);
    if (aba === 'aguardando') r.maisAntiga = maisAntiga(r.maisAntiga, n.enviada_em);
    if (aba === 'em_lancamento' && usuarioId && n.lancamento_iniciado_por === usuarioId) r.comVoce++;
  }
  return r;
}

// Empresas agrupadas por rede, com o que falta em cada uma. `empresas` entra mesmo
// sem nota (aparece "Em dia"). Rede e empresa em ordem alfabética, para o lugar não mudar.
export function resumoPorRede(notas, empresas, nomeRede) {
  const mapa = new Map();
  const obter = (id, c) => {
    if (!mapa.has(id)) {
      mapa.set(id, { id, nome: c?.nome || '—', cnpj: c?.cnpj || '', rede: chaveRedeDe(c), aguardando: 0, em_lancamento: 0, cobrar: 0, prazo: 0, maisAntiga: null });
    }
    return mapa.get(id);
  };
  for (const c of empresas || []) obter(c.id, c);
  for (const n of notas) {
    const e = obter(n.cliente?.id || n.cliente_id, n.cliente);
    for (const f of ['aguardando', 'em_lancamento', 'cobrar', 'prazo']) if (notaNaFila(n, f)) e[f]++;
    if (abaDaNota(n) === 'aguardando') e.maisAntiga = maisAntiga(e.maisAntiga, n.enviada_em);
  }
  const redes = new Map();
  for (const e of mapa.values()) {
    if (!redes.has(e.rede)) redes.set(e.rede, { chave: e.rede, nome: nomeRede?.get(e.rede) || 'Sem rede', aguardando: 0, empresas: [] });
    const r = redes.get(e.rede);
    r.empresas.push(e);
    r.aguardando += e.aguardando;
  }
  const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');
  return [...redes.values()].map(r => ({ ...r, empresas: r.empresas.sort(porNome) })).sort(porNome);
}

export const temPendencia = (e) => e.aguardando > 0 || e.em_lancamento > 0 || e.prazo > 0;

// ordem: 'antigas' | 'recentes' (pela data da fila) | 'prazo'. Sem data vai para o fim.
export function ordenarNotas(notas, ordem, campoTs) {
  const valor = ordem === 'prazo' ? (n) => n.prazoInfo?.dias : (n) => (n[campoTs] ? Date.parse(n[campoTs]) : undefined);
  const sinal = ordem === 'recentes' ? -1 : 1;
  return [...notas].sort((a, b) => {
    const x = valor(a); const y = valor(b);
    if (x == null || y == null) return (x == null) - (y == null);
    return (x - y) * sinal;
  });
}
