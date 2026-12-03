// Boa Vista e-extrato → transações do Diagnóstico de cartões.
// Tabelas I (operadoras) e II (bandeiras) do Manual de Integração Web Services
// v9.3.2. A API devolve só o código; aqui viram nome (o mesmo texto usado na
// parametrização das contas de cartão: CIELO, REDE, GETNET, STONE, SIPAG…).

export const OPERADORAS = {
  1: 'AMEX', 2: 'CIELO', 3: 'CREDISHOP', 4: 'FORTBRASIL', 5: 'MAISFACIL', 6: 'REDE', 7: 'GETNET',
  8: 'GOODCARD', 9: 'LIBERCARD', 10: 'HAGANA', 11: 'BANESECARD', 12: 'TICKET', 13: 'FIRSTDATA',
  15: 'TRIBANCO', 16: 'CETELEM', 17: 'SODEXO', 18: 'VR BENEFICIOS', 20: 'VERO', 21: 'LOSANGO',
  23: 'UP BRASIL', 24: 'VALECARD', 25: 'COMPROCARD', 26: 'FANCARD', 27: 'ECXCARD', 28: 'BANESCARD',
  29: 'CABAL', 30: 'USECRED', 31: 'FITCARD', 32: 'PLANVALE', 33: 'ABRAPETITE', 34: 'SENFF', 35: 'STONE',
  36: 'USACARD', 37: 'BNB', 38: 'REDETREL', 39: 'BENVISAVALE', 40: 'MURY', 41: 'BANRICARD',
  42: 'GREENCARD', 43: 'CDCCARD', 44: 'CALCARD', 45: 'CONNECTYPAY', 46: 'VALECON', 47: 'PAYPAL',
  48: 'COOPERCARD', 49: 'MERCADO PAGO', 50: 'SOROCRED', 58: 'VOLUS', 59: 'PERSONALCARD', 60: 'VALESHOP',
  63: 'NUTRICASH', 65: 'VEROCHEQUE', 66: 'BIGCARD', 67: 'BANPARA', 69: 'MERCADO LIVRE', 72: 'BRASILCARD',
  73: 'CREDSYSTEM', 75: 'GLOBAL PAYMENTS', 78: 'DMCARD', 81: 'MAXXCARD', 84: 'PAGSEGURO', 87: 'LINXPAY',
  88: 'CREDNOSSO', 95: 'LECARD', 100: 'VERDECARD', 104: 'ONECARD', 105: 'SAFRA PAY', 108: 'REDETENDENCIA',
  110: 'SIPAG', 129: 'CREDZ', 137: 'SICRED', 149: 'PICPAY', 159: 'ACCREDITO', 178: 'ITI', 193: 'ADYEN',
  195: 'PIX ITAU', 219: 'AME', 226: 'PAGARME', 231: 'SEM PARAR', 233: 'IFOOD', 242: 'TRUCKPAD',
  257: 'TRUCKPAG', 262: 'C6', 263: 'ALELO', 264: 'SHELLBOX', 267: 'PIX SANTANDER', 268: 'PIX BRADESCO',
  270: 'PIX BB', 273: 'MEGAVALE', 326: 'DESCONHECIDO', 760: 'BMGCARD', 765: 'BKBANK', 767: 'SERVIPA',
  769: 'GRANITO',
};

export const BANDEIRAS = {
  1: 'VISA', 2: 'MASTERCARD', 3: 'HIPERCARD', 4: 'CREDISHOP', 5: 'DINERS CLUB', 6: 'FORTBRASIL', 7: 'ELO',
  8: 'CABAL', 9: 'AMEX', 10: 'AGIPLAN', 11: 'AURA', 12: 'AVISTA', 13: 'BANESECARD', 14: 'CREDSYSTEM',
  15: 'CREDZ', 16: 'CUP CR', 17: 'DISCOVER', 19: 'GOODCARD', 20: 'LIBERCARD', 21: 'SICREDI', 22: 'SODEXO',
  23: 'SOROCRED', 24: 'TICKET RESTAURANT', 25: 'TICKET CAR', 26: 'TRICARD', 27: 'DINERS', 28: 'BANESCARD',
  29: 'VRBENEFICIOS', 30: 'PROTEGECARD', 31: 'FITCARD', 33: 'BANRICARD', 34: 'VERDECARD', 35: 'BANRICOMPRAS',
  36: 'LOSANGO', 38: 'POLICARD', 39: 'COMPROCARD', 40: 'USACARD', 41: 'TICKET ALIMENTACAO', 42: 'FANCARD',
  43: 'ECXCARD', 44: 'VALECARD', 45: 'USECRED', 46: 'PLANVALE', 47: 'SENFF', 48: 'ABRAPETITE', 49: 'BNB',
  52: 'GREENCARD', 53: 'JCB', 54: 'CALCARD', 69: 'PAYPAL', 76: 'NUTRICASH', 78: 'VEROCHEQUE', 79: 'BIGCARD',
  97: 'PAGSEGURO', 104: 'SAFRAPAY', 125: 'GLOBAL PAYMENTS', 141: 'COOPERCARD', 146: 'DINHEIRO EM CONTA',
  149: 'NAO INFORMADO', 157: 'MERCADO PAGO', 160: 'PICPAY', 162: 'IPIRANGA', 165: 'PAGBANK', 167: 'LINXPAY',
  168: 'MASTER', 175: 'PIX', 176: 'C6', 177: 'ALELO', 233: 'IFOOD', 15467: 'MAESTRO', 15487: 'TICKET FLEX',
  15489: 'BOLETO', 15492: 'CIELO', 15512: 'ALELO', 15522: 'STONE', 15531: 'PIX QRCODE', 39064: 'REDE',
};

export const nomeOperadora = (cod) => OPERADORAS[Number(cod)] || (cod != null && cod !== '' ? `OPERADORA ${cod}` : '');
export const nomeBandeira = (cod) => BANDEIRAS[Number(cod)] || (cod != null && cod !== '' ? `BANDEIRA ${cod}` : '');

// produto: 'C' | 'D' (às vezes vem por extenso: "CRÉDITO", "DÉBITO").
export function modalidadeDoProduto(produto) {
  const p = String(produto || '').trim().toUpperCase();
  if (p.startsWith('D')) return 'Débito';
  if (p.startsWith('C')) return 'Crédito';
  return p;
}

// Converte as vendas de retorno/v9/venda no formato que o diagnóstico usa
// (o mesmo dos arquivos). `norm` traz as normalizações do diagnóstico para as
// chaves casarem igual às dos arquivos: { bandeira, modalidade, autorizacao }.
// Venda com plano > 1 = parcelada (uma linha só, valor da venda).
export function vendasParaTransacoes(itens, norm) {
  const lista = [];
  const cobertos = new Set();
  let ignoradas = 0, canceladas = 0;
  (itens || []).forEach(v => {
    const status = String(v?.status || '').toUpperCase();
    if (status === 'CAN' || status === 'CTP') { canceladas++; return; }
    const valor = Number(v?.valorVenda ?? v?.valorBruto ?? v?.valor);
    // Sem autorização, o NSU serve de chave (o manual aceita um ou outro).
    const aut = norm.autorizacao(v?.autorizacao || v?.nsu);
    if (!Number.isFinite(valor) || !aut) { ignoradas++; return; }
    const adq = norm.bandeira(nomeOperadora(v.rede));
    const band = norm.bandeira(nomeBandeira(v.bandeira));
    const modal = norm.modalidade(modalidadeDoProduto(v.produto));
    const plano = parseInt(String(v.plano ?? ''), 10) || 0;
    const val = Number(valor.toFixed(2));
    lista.push({
      adquirente: adq, bandeira: band, modalidade: modal, autorizacao: aut, valor: val,
      hora: String(v.horaVenda || '').trim(), data: v.dataVenda || null,
      parceladoEquals: plano > 1, parcelasEquals: plano > 1 ? plano : null,
      origem: 'Boa Vista', nsu: v.nsu || '', codigoLoja: v.codigoLojaErp || '',
      key: `${adq}|${band}|${modal}|${aut}|${val.toFixed(2)}`,
    });
    if (adq) cobertos.add(adq);
  });
  const total = lista.reduce((s, t) => s + t.valor, 0);
  return { lista, total, ignoradas, canceladas, cobertos };
}
