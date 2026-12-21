// ============================================================
// Leitura do XML da NFS-e Nacional (leiaute do Sistema Nacional NFS-e) e dos
// eventos (cancelamento/substituição) — migration 266, aba "Serviços".
//
// JS puro, sem Deno nem DOM: a Edge nfse-sync importa daqui e o Vitest testa
// o mesmo arquivo (src/utils/nfseXml.test.js). Por expressão regular, como o
// utils/nfeXml.js da NF-e: só os campos que a tela usa.
//
//   <NFSe><infNFSe Id="NFS{50 dígitos}"> nNFSe, dhProc, xLocEmi, xLocPrestacao,
//     xTribNac, emit(CNPJ|CPF, xNome), valores(vLiq, vISSQN, vTotalRet),
//     <DPS><infDPS> dhEmi, dCompet, prest, toma(CNPJ|CPF|NIF, xNome), interm,
//     serv/cServ(cTribNac, xDescServ), valores/vServPrest/vServ,
//     trib/tribMun/tpRetISSQN (1 não retido; 2 tomador; 3 intermediário)
//   <evento>...<infPedReg> chNFSe, dhEvento, <e101101> (o grupo dá o tipo)
// ============================================================

const RE_ESC = /[.*+?^${}()|[\]\\]/g;
const esc = (s) => s.replace(RE_ESC, '\\$&');
const soDigitos = (v) => String(v ?? '').replace(/\D/g, '');

/** XML cru dentro da 1ª tag `nome` (ignora prefixo de namespace e atributos). */
export function bloco(xml, nome) {
  if (!xml) return null;
  const m = String(xml).match(new RegExp(`<(?:\\w+:)?${esc(nome)}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${esc(nome)}>`));
  return m ? m[1] : null;
}

/** Texto da 1ª tag `nome` (entidades desfeitas). */
export function tag(xml, nome) {
  const b = bloco(xml, nome);
  return b == null ? null : desfazerEntidades(b.trim());
}

function desfazerEntidades(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&');
}

const numero = (v) => {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

const documento = (bloco) => soDigitos(tag(bloco, 'CNPJ') || tag(bloco, 'CPF') || '') || (tag(bloco, 'NIF') || null);

export const ehEvento = (xml) => /<(?:\w+:)?(evento|pedRegEvento)[\s>]/.test(String(xml || '')) && !/<(?:\w+:)?infNFSe[\s>]/.test(String(xml || ''));

/** Campos da NFS-e (null se não parecer uma NFS-e). */
export function lerNfse(xml) {
  const txt = String(xml || '');
  const inf = txt.match(/<(?:\w+:)?infNFSe\b([^>]*)>/);
  if (!inf) return null;
  const id = (inf[1].match(/Id="([^"]+)"/) || [])[1] || '';
  const chave = (id.match(/(\d{50})/) || [])[1] || soDigitos(id) || null;
  const dps = bloco(txt, 'infDPS') || '';
  const emit = bloco(txt, 'emit') || '';
  const toma = bloco(dps, 'toma') || '';
  const interm = bloco(dps, 'interm') || '';
  const prest = bloco(dps, 'prest') || '';
  const cServ = bloco(dps, 'cServ') || '';
  const tpRet = tag(dps, 'tpRetISSQN');
  return {
    chave,
    numero: tag(txt, 'nNFSe'),
    cStat: tag(txt, 'cStat'),
    dataEmissao: tag(dps, 'dhEmi') || tag(txt, 'dhProc'),
    dataCompetencia: tag(dps, 'dCompet'),
    prestador: { doc: documento(emit) || documento(prest), nome: tag(emit, 'xNome') || tag(prest, 'xNome') },
    tomador: { doc: documento(toma), nome: tag(toma, 'xNome') },
    intermediario: { doc: documento(interm), nome: tag(interm, 'xNome') },
    municipio: tag(txt, 'xLocPrestacao') || tag(txt, 'xLocEmi'),
    codigoServico: tag(cServ, 'cTribNac'),
    descricaoServico: tag(cServ, 'xDescServ') || tag(txt, 'xTribNac'),
    valorServico: numero(tag(dps, 'vServ')),
    valorLiquido: numero(tag(txt, 'vLiq')),
    valorIss: numero(tag(txt, 'vISSQN')),
    issRetido: tpRet == null ? null : tpRet === '2' || tpRet === '3',
    valorRetencoes: numero(tag(txt, 'vTotalRet')),
  };
}

// Tipo do evento → situação da nota. 101101 cancelamento, 105102 cancelamento
// por substituição; 305101 cancelamento por ofício (conferir no leiaute de eventos).
export const SITUACAO_EVENTO = { 101101: 'cancelada', 305101: 'cancelada', 105102: 'substituida' };

/** Evento: chave da NFS-e, tipo (6 dígitos) e quando. null se não for evento. */
export function lerEvento(xml) {
  const txt = String(xml || '');
  if (!ehEvento(txt)) return null;
  const tipo = (txt.match(/<(?:\w+:)?e(\d{6})[\s>/]/) || [])[1] || null;
  const chave = soDigitos(tag(txt, 'chNFSe')) || null;
  if (!chave || !tipo) return null;
  return { chave, tipo, data: tag(txt, 'dhEvento') || tag(txt, 'dhProc'), situacao: SITUACAO_EVENTO[tipo] || null };
}

/** Como a empresa (CNPJ) aparece na nota: tomador > intermediário > prestador. */
export function papelDaEmpresa(nota, cnpj) {
  const c = soDigitos(cnpj);
  if (!nota || !c) return null;
  if (nota.tomador?.doc === c) return 'tomador';
  if (nota.intermediario?.doc === c) return 'intermediario';
  if (nota.prestador?.doc === c) return 'prestador';
  return null;
}
