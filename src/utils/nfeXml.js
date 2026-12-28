// Leitura do XML da NF-e (nfeProc ou NFe) — chave, CNPJ do emitente e itens.
// Adaptado do lerNfeXml do NotaOK, mas SEM DOMParser: as tags da NF-e são
// fixas e sem aninhamento ambíguo dentro de <prod>, então dá para ler por
// expressão regular. Assim funciona no navegador, no Deno e nos testes (node).
// Tolera XML "sujo" (BOM, prefixo de namespace, "&" sem escapar, lixo no fim).

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodificar(v) {
  return String(v ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
      if (e[0] === '#') {
        const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return ENTIDADES[e.toLowerCase()] ?? m;
    })
    .trim();
}

// Conteúdo da 1ª tag `nome` dentro de `bloco` (aceita prefixo de namespace).
function tag(bloco, nome) {
  const m = String(bloco || '').match(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`));
  return m ? decodificar(m[1]) : '';
}
function bloco(texto, nome) {
  const m = String(texto || '').match(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>[\\s\\S]*?</(?:\\w+:)?${nome}>`));
  return m ? m[0] : '';
}
const num = (v) => {
  const n = Number(String(v || '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
// "SEM GTIN" e afins viram vazio.
const gtin = (v) => (/^\d{8,14}$/.test(v) ? v : '');

// Quanto o item pesa no TOTAL da nota (vNF): produtos − desconto + frete, seguro,
// outras despesas, IPI, II e ST. indTot = 0: o item não compõe o total.
function valorNaNota(prod, det) {
  if (tag(prod, 'indTot') === '0') return 0;
  const soma = (origem, nomes) => nomes.reduce((s, n) => s + num(tag(origem, n)), 0);
  const imposto = bloco(det, 'imposto');
  const desonerado = tag(imposto, 'indDeduzDeson') === '1' ? num(tag(imposto, 'vICMSDeson')) : 0;
  const v = soma(prod, ['vProd', 'vFrete', 'vSeg', 'vOutro']) - num(tag(prod, 'vDesc'))
    + soma(imposto, ['vICMSST', 'vFCPST', 'vIPI', 'vII']) - desonerado;
  return Math.round(v * 100) / 100;
}

export function lerNfeXml(texto) {
  const t = String(texto ?? '').replace(/^\uFEFF/, '');
  const inf = bloco(t, 'infNFe');
  if (!inf) throw new Error('Este arquivo não é o XML de uma NF-e (não tem infNFe).');

  const id = (inf.match(/<(?:\w+:)?infNFe[^>]*\bId="([^"]*)"/) || [])[1] || '';
  const chave = id.replace(/\D/g, '') || tag(t, 'chNFe').replace(/\D/g, '');
  const emit = bloco(inf, 'emit');

  const itens = [];
  const reDet = /<(?:\w+:)?det\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?det>/g;
  let m;
  while ((m = reDet.exec(inf))) {
    const nItem = Number((m[1].match(/nItem="(\d+)"/) || [])[1]) || itens.length + 1;
    const p = bloco(m[2], 'prod');
    itens.push({
      n_item: nItem,
      codigo_fornecedor: tag(p, 'cProd'),
      ean: gtin(tag(p, 'cEAN')),
      ean_trib: gtin(tag(p, 'cEANTrib')),
      descricao: tag(p, 'xProd'),
      ncm: tag(p, 'NCM'),
      cfop: tag(p, 'CFOP'),
      unidade: tag(p, 'uCom'),
      quantidade: num(tag(p, 'qCom')),
      valor_unitario: num(tag(p, 'vUnCom')),
      valor_total: num(tag(p, 'vProd')),
      unidade_trib: tag(p, 'uTrib'),
      quantidade_trib: num(tag(p, 'qTrib')),
      valor_nota: valorNaNota(p, m[2]),
    });
  }
  if (!itens.length) throw new Error('O XML não tem itens (pode ser só o resumo da nota, que chega antes da Ciência).');
  return { chave, cnpjEmitente: tag(emit, 'CNPJ') || tag(emit, 'CPF'), itens };
}

export const ehXml = (arquivo) => /xml/i.test(arquivo?.mime_type || arquivo?.type || '')
  || /\.xml$/i.test(arquivo?.nome_original || arquivo?.name || '');

// Bytes → texto (UTF-8; se não for, Windows-1252 — comum em XML exportado de ERP).
export function textoDosBytes(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

// ─── Comparações (tela da CCI) ────────────────────────────────

// Item do XML × item conferido, em unidades (qtd do XML × fator).
export function compararQuantidade(x, conferido) {
  if (x?.nao_veio) return { situacao: 'nao_veio' };
  if (!conferido) return { situacao: 'sem_ligacao' };
  const esperado = Number(x.quantidade || 0) * Number(x.fator || 1);
  const contado = Number(conferido.quantidade || 0);
  const dif = Math.round((contado - esperado) * 1000) / 1000;
  return { situacao: dif === 0 ? 'confere' : dif < 0 ? 'falta' : 'sobra', esperado, contado, dif };
}

const perto = (a, b) => Math.abs(a - b) <= Math.max(0.005, Math.abs(b) * 0.005); // meio centavo ou 0,5%
const mesmaUn = (a, b) => !!a && !!b && String(a).trim().toUpperCase() === String(b).trim().toUpperCase();

// Valor desta nota × última compra do produto (Webposto). Por unidade quando a
// última compra informa quantas unidades vêm na embalagem; senão compara o valor
// da embalagem (mesma unidade comercial ou mesmo valor).
export function compararPreco(x, conferido, ultima) {
  if (!conferido) return { situacao: 'sem_ligacao' };
  const unidades = Number(conferido.quantidade || 0);
  const r = { modo: 'embalagem', atual: Number(x.valor_unitario || 0), un: x.unidade || 'emb.' };
  if (!ultima) return { situacao: 'sem_historico', ...r };
  if (ultima.preco_unidade != null && Number(ultima.preco_unidade) > 0 && unidades > 0) {
    Object.assign(r, { modo: 'unidade', atual: Number(x.valor_total || 0) / unidades, anterior: Number(ultima.preco_unidade), un: 'un' });
  } else {
    r.anterior = Number(ultima.preco || 0);
    if (!(r.anterior > 0)) return { situacao: 'sem_comparacao', ...r };
    if (!perto(r.atual, r.anterior) && !mesmaUn(x.unidade, ultima.unidade)) return { situacao: 'sem_comparacao', ...r };
  }
  if (perto(r.atual, r.anterior)) return { situacao: 'confere', ...r, dif: 0 };
  const dif = r.atual - r.anterior;
  return { situacao: 'diferente', ...r, dif, pct: (dif / r.anterior) * 100 };
}
