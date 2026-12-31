// Gravador enxuto de .xlsx com estilo (cores, fontes, bordas, logo, link, filtro,
// painel congelado e impressão). A lib `xlsx` que usamos para ler e para as
// exportações simples não grava estilo; aqui montamos o pacote direto (fflate).
//
// gerarXlsx({ titulo, estilos, abas }) → Uint8Array
//   estilos: { nome: { fonte, tam, negrito, cor, fundo, borda, h, v, quebra, recuo, formato } }  (cores 'RRGGBB')
//            formato: 'texto' | 'dataHora'
//   abas: [{ nome, colunas: [larguras], linhas: [{ altura?, celulas: [{ v, s, link? } | null] }],
//            mesclar?: ['A1:C1'], congelar?: nº de linhas, repetir?: linha repetida na impressão,
//            filtro?: 'A1:K20', imagem?: { png: Uint8Array, larg, alt, x?, y? } }]     (imagem em px)
//   v: string → sempre texto (nunca fórmula); number → número; Date → data/hora local.

import { zipSync, strToU8 } from 'fflate';

const CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG = 'http://schemas.openxmlformats.org/package/2006';
const FORMATOS = { texto: 49, dataHora: 164 };
const EMU = 9525; // por pixel

// Escapa o XML, tira caracteres de controle inválidos e protege o "_x0041_" (que o Excel decodificaria)
export const escXml = (t) => String(t ?? '')
  .replace(/\r\n?/g, '\n')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/_(?=x[0-9a-fA-F]{4}_)/g, '_x005F_')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const letraColuna = (i) => (i >= 26 ? letraColuna(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

// Data local → número de série do Excel
export const serialExcel = (d) => (d.getTime() - d.getTimezoneOffset() * 60000) / 86400000 + 25569;

function xmlEstilos(estilos) {
  const fontes = ['<font><sz val="10"/><name val="Arial"/><family val="2"/></font>'];
  const fundos = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const bordas = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const indice = {};
  const id = (lista, xml) => { const i = lista.indexOf(xml); return i >= 0 ? i : lista.push(xml) - 1; };
  Object.entries(estilos).forEach(([nome, e]) => {
    const f = id(fontes, `<font>${e.negrito ? '<b/>' : ''}<sz val="${e.tam || 10}"/><color rgb="FF${e.cor || '22262B'}"/><name val="${e.fonte || 'Arial'}"/></font>`);
    const p = e.fundo ? id(fundos, `<fill><patternFill patternType="solid"><fgColor rgb="FF${e.fundo}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const b = e.borda ? id(bordas, `<border><left/><right/><top/><bottom style="thin"><color rgb="FF${e.borda}"/></bottom><diagonal/></border>`) : 0;
    indice[nome] = xfs.push(`<xf numFmtId="${FORMATOS[e.formato] || 0}" fontId="${f}" fillId="${p}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">`
      + `<alignment horizontal="${e.h || 'left'}" vertical="${e.v || 'center'}"${e.quebra ? ' wrapText="1"' : ''}${e.recuo ? ` indent="${e.recuo}"` : ''}/></xf>`) - 1;
  });
  const lista = (tag, xs) => `<${tag} count="${xs.length}">${xs.join('')}</${tag}>`;
  const xml = `${CAB}<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy\\ hh:mm"/></numFmts>`
    + lista('fonts', fontes) + lista('fills', fundos) + lista('borders', bordas)
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' + lista('cellXfs', xfs)
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  return { xml, indice };
}

function xmlAba(aba, indice) {
  const rels = [];   // [{ id, tipo, alvo, externo }]
  const links = [];
  const linhas = aba.linhas.map((l, i) => {
    const cels = (l.celulas || []).map((c, j) => {
      if (!c) return '';
      const ref = `${letraColuna(j)}${i + 1}`;
      const s = c.s != null ? ` s="${indice[c.s] ?? 0}"` : '';
      if (c.link) { const rid = `rId${rels.length + 1}`; rels.push({ id: rid, tipo: 'hyperlink', alvo: c.link, externo: true }); links.push(`<hyperlink ref="${ref}" r:id="${rid}"/>`); }
      if (c.v == null || c.v === '') return `<c r="${ref}"${s}/>`;
      if (c.v instanceof Date) return `<c r="${ref}"${s}><v>${serialExcel(c.v)}</v></c>`;
      if (typeof c.v === 'number') return `<c r="${ref}"${s}><v>${c.v}</v></c>`;
      return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escXml(c.v)}</t></is></c>`;
    }).join('');
    return `<row r="${i + 1}"${l.altura ? ` ht="${l.altura}" customHeight="1"` : ''}>${cels}</row>`;
  }).join('');
  let desenho = '';
  if (aba.imagem) { const rid = `rId${rels.length + 1}`; rels.push({ id: rid, tipo: 'drawing', alvo: '', externo: false }); desenho = `<drawing r:id="${rid}"/>`; }
  const n = aba.congelar;
  const ultima = `${letraColuna(aba.colunas.length - 1)}${aba.linhas.length}`;
  // A ordem dos elementos é fixa no padrão (fora dela o Excel pede reparo)
  const xml = `${CAB}<worksheet xmlns="${NS}" xmlns:r="${NS_R}"><sheetPr><tabColor rgb="FF${aba.corAba || '0E766D'}"/><pageSetUpPr fitToPage="1"/></sheetPr>`
    + `<dimension ref="A1:${ultima}"/><sheetViews><sheetView showGridLines="0"${aba.ativa ? ' tabSelected="1"' : ''} workbookViewId="0">`
    + (n ? `<pane ySplit="${n}" topLeftCell="A${n + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${n + 1}" sqref="A${n + 1}"/>` : '')
    + '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>'
    + `<cols>${aba.colunas.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${linhas}</sheetData>`
    + (aba.filtro ? `<autoFilter ref="${aba.filtro}"/>` : '')
    + (aba.mesclar?.length ? `<mergeCells count="${aba.mesclar.length}">${aba.mesclar.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '')
    + (links.length ? `<hyperlinks>${links.join('')}</hyperlinks>` : '')
    + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>'
    + '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>'
    + `<headerFooter><oddFooter>${escXml(`&L&8${(aba.rodape || '').replace(/&/g, '&&')}&R&8Página &P de &N`)}</oddFooter></headerFooter>`
    + `<ignoredErrors><ignoredError sqref="A1:${ultima}" numberStoredAsText="1"/></ignoredErrors>`
    + `${desenho}</worksheet>`;
  return { xml, rels };
}

const xmlRels = (rels) => `${CAB}<Relationships xmlns="${NS_PKG}/relationships">${rels.map(r =>
  `<Relationship Id="${r.id}" Type="${r.tipo.startsWith('http') ? r.tipo : `${NS_R}/${r.tipo}`}" Target="${escXml(r.alvo)}"${r.externo ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;

function xmlDesenho({ larg, alt, x = 0, y = 0 }) {
  const A = 'http://schemas.openxmlformats.org/drawingml/2006';
  return `${CAB}<xdr:wsDr xmlns:xdr="${A}/spreadsheetDrawing" xmlns:a="${A}/main"><xdr:oneCellAnchor>`
    + `<xdr:from><xdr:col>0</xdr:col><xdr:colOff>${x * EMU}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>${y * EMU}</xdr:rowOff></xdr:from>`
    + `<xdr:ext cx="${Math.round(larg * EMU)}" cy="${Math.round(alt * EMU)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo" descr="CCI Consultoria Inteligente"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>`
    + `<xdr:blipFill><a:blip xmlns:r="${NS_R}" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`
    + `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(larg * EMU)}" cy="${Math.round(alt * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
}

export function gerarXlsx({ titulo = '', estilos = {}, abas }) {
  const { xml: xmlEst, indice } = xmlEstilos(estilos);
  const arq = {};
  const tipos = [];
  const tipo = (parte, t) => tipos.push(`<Override PartName="${parte}" ContentType="application/vnd.openxmlformats-${t}+xml"/>`);
  const nomeRef = (n) => `'${n.replace(/'/g, "''")}'`;
  const definidos = [];

  abas.forEach((aba, i) => {
    const k = i + 1;
    const { xml, rels } = xmlAba({ ...aba, ativa: i === 0 }, indice);
    arq[`xl/worksheets/sheet${k}.xml`] = strToU8(xml);
    tipo(`/xl/worksheets/sheet${k}.xml`, 'officedocument.spreadsheetml.worksheet');
    if (aba.imagem) {
      rels.find(r => r.tipo === 'drawing').alvo = `../drawings/drawing${k}.xml`;
      arq[`xl/drawings/drawing${k}.xml`] = strToU8(xmlDesenho(aba.imagem));
      arq[`xl/drawings/_rels/drawing${k}.xml.rels`] = strToU8(xmlRels([{ id: 'rId1', tipo: 'image', alvo: `../media/image${k}.png` }]));
      arq[`xl/media/image${k}.png`] = aba.imagem.png;
      tipo(`/xl/drawings/drawing${k}.xml`, 'officedocument.drawing');
    }
    if (rels.length) arq[`xl/worksheets/_rels/sheet${k}.xml.rels`] = strToU8(xmlRels(rels));
    const abs = (ref) => ref.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2');
    if (aba.filtro) definidos.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${escXml(`${nomeRef(aba.nome)}!${abs(aba.filtro)}`)}</definedName>`);
    if (aba.repetir) definidos.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${escXml(`${nomeRef(aba.nome)}!$${aba.repetir}:$${aba.repetir}`)}</definedName>`);
  });

  arq['xl/workbook.xml'] = strToU8(`${CAB}<workbook xmlns="${NS}" xmlns:r="${NS_R}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="15000"/></bookViews><sheets>${
    abas.map((a, i) => `<sheet name="${escXml(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${definidos.length ? `<definedNames>${definidos.join('')}</definedNames>` : ''}</workbook>`);
  arq['xl/_rels/workbook.xml.rels'] = strToU8(xmlRels([
    ...abas.map((_, i) => ({ id: `rId${i + 1}`, tipo: 'worksheet', alvo: `worksheets/sheet${i + 1}.xml` })),
    { id: `rId${abas.length + 1}`, tipo: 'styles', alvo: 'styles.xml' },
  ]));
  arq['xl/styles.xml'] = strToU8(xmlEst);
  arq['docProps/core.xml'] = strToU8(`${CAB}<cp:coreProperties xmlns:cp="${NS_PKG}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escXml(titulo)}</dc:title><dc:creator>CCI Consultoria Inteligente</dc:creator></cp:coreProperties>`);
  arq['_rels/.rels'] = strToU8(xmlRels([
    { id: 'rId1', tipo: 'officeDocument', alvo: 'xl/workbook.xml' },
    { id: 'rId2', tipo: `${NS_PKG}/relationships/metadata/core-properties`, alvo: 'docProps/core.xml' },
  ]));
  tipo('/xl/workbook.xml', 'officedocument.spreadsheetml.sheet.main');
  tipo('/xl/styles.xml', 'officedocument.spreadsheetml.styles');
  tipos.push('<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>');
  return zipSync({
    '[Content_Types].xml': strToU8(`${CAB}<Types xmlns="${NS_PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${tipos.join('')}</Types>`),
    ...arq,
  });
}
