// Stone Conciliação — funções puras (rótulos, CNPJ, ponte p/ o Diagnosticar cartões).

export const STATUS_CONSENTIMENTO = {
  solicitado: { rot: 'Aguardando lojista', cor: 'amber', dica: 'Pedido enviado. A Stone mandou e-mail ao lojista para aprovar.' },
  pending: { rot: 'Pendente', cor: 'amber', dica: 'A Stone registrou o pedido; falta o lojista aprovar no e-mail.' },
  accepted: { rot: 'Aprovado', cor: 'green', dica: 'O lojista aprovou. Credenciais recebidas.' },
  active: { rot: 'Ativo', cor: 'green', dica: 'Credenciais em uso (token já gerado).' },
  denied: { rot: 'Negado', cor: 'red', dica: 'O lojista negou o acesso. Pode pedir de novo.' },
  revoked: { rot: 'Revogado', cor: 'red', dica: 'O lojista revogou o acesso. É preciso um novo consentimento.' },
  erro: { rot: 'Erro', cor: 'red', dica: '' },
};

export const POI_TYPES = ['POS', 'MicroPOS', 'TEF', 'Link', 'TapOnPhone', 'WhatsAppPay', 'Ecommerce', 'ManualEntry'];

export const soDigitos = (s) => String(s ?? '').replace(/\D/g, '');

export function formatarDocumento(doc) {
  const d = soDigitos(doc);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return doc || '';
}

// Dígitos verificadores do CNPJ.
export function cnpjValido(doc) {
  const d = soDigitos(doc);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const dv = (base) => {
    const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = base.split('').reduce((a, c, i) => a + Number(c) * pesos[i], 0) % 11;
    return s < 2 ? 0 : 11 - s;
  };
  return dv(d.slice(0, 12)) === Number(d[12]) && dv(d.slice(0, 13)) === Number(d[13]);
}

export const podeBaixar = (estab) => !!estab && estab.tem_senha && ['accepted', 'active'].includes(estab.status);

// "2026-11-28 14:03:22" → "28/11 14:03"
export function dataHoraCurta(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  return m ? `${m[3]}/${m[2]} ${m[4]}:${m[5]}` : '';
}

// Vendas da Stone → "arquivo de vendas" do Diagnosticar cartões (mesmo formato de
// um CSV enviado: headers + rows de texto). Só capturas (venda do dia); a venda
// cancelada no mesmo dia sai (não existe no caixa). Os cabeçalhos casam com os
// apelidos de utils/layoutsCartoes → o mapeamento de colunas é automático.
export const HEADERS_STONE = ['Bandeira', 'Modalidade', 'Código de autorização', 'Valor bruto', 'Hora da venda', 'NSU Stone'];

export function transacoesParaArquivoVendas(transacoes) {
  const rows = [];
  let canceladas = 0;
  (transacoes || []).forEach(t => {
    if (!t.capturada) return;
    const bruto = Number(t.valor_capturado) || 0;
    const cancelado = Number(t.valor_cancelado) || 0;
    if (t.cancelada && cancelado >= bruto - 0.005) { canceladas++; return; }
    const valor = bruto - (t.cancelada ? cancelado : 0); // cancelamento parcial
    const parcelado = (Number(t.parcelas) || 0) > 1 || /parcel/i.test(t.parcelamento || '');
    rows.push([
      t.bandeira || '',
      parcelado ? `${t.modalidade || 'Crédito'} parcelado` : (t.modalidade || ''),
      t.autorizacao || '',
      valor.toFixed(2), // parcelada: uma linha só, com o total da venda
      String(t.data_captura || '').slice(11, 19),
      t.acquirer_transaction_key || '',
    ]);
  });
  return { headers: HEADERS_STONE, rows, canceladas };
}

// Totais de uma lista de vendas (só capturas).
export function resumoTransacoes(transacoes) {
  const r = { qtd: 0, bruto: 0, liquido: 0, taxa: 0, canceladas: 0, valorCancelado: 0, porBandeira: {} };
  (transacoes || []).forEach(t => {
    if (t.cancelada) { r.canceladas++; r.valorCancelado += Number(t.valor_cancelado) || 0; }
    if (!t.capturada) return;
    const b = Number(t.valor_capturado) || 0;
    r.qtd++; r.bruto += b; r.liquido += Number(t.valor_liquido) || 0; r.taxa += Number(t.valor_taxa) || 0;
    const k = `${t.bandeira || '—'} · ${t.modalidade || '—'}`;
    const g = r.porBandeira[k] || (r.porBandeira[k] = { chave: k, qtd: 0, bruto: 0, liquido: 0 });
    g.qtd++; g.bruto += b; g.liquido += Number(t.valor_liquido) || 0;
  });
  return r;
}
