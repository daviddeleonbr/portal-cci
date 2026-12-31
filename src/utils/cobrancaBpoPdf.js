// PDF do demonstrativo de cobrança do BPO (migration 272). É o documento enviado
// ao cliente todo mês: resumo, parcela fixa, contas conciliadas, serviços por volume
// e as relações de notas e títulos (anexos).
// Identidade visual do papel timbrado da CCI (public/papel-timbrado.png): logo,
// fio cinza com detalhe amarelo, rodapé com contatos; fonte Sora (public/fonts/pdf,
// OFL) e cores da marca. Sem a fonte/logo (falha de rede) cai para Helvetica/texto.

import { formatCurrency } from './format';
import { rotuloTipoConta, dataBR, linhasNotas, divisaoTitulos } from './cobrancaBpo';

// Cores da marca (materiais_comerciais/_fontes/gerar_apresentacao.js)
export const PET = [14, 118, 109], AMAR = [252, 182, 26], AZUL = [31, 43, 58], GRAF = [34, 38, 43];
export const CINZA = [91, 102, 114], CINZA_CL = [138, 150, 163], LINHA = [220, 227, 230], OFF = [247, 247, 247];

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesPorExtenso = (c) => { const m = Number(String(c).slice(5, 7)); const n = MESES[m - 1] || ''; return `${n.charAt(0).toUpperCase()}${n.slice(1)} de ${String(c).slice(0, 4)}`; };
const rotuloComp = (c) => `${String(c).slice(5, 7)}/${String(c).slice(0, 4)}`;
const intervalo = (p) => (p?.de && p?.ate ? `${dataBR(p.de).slice(0, 5)} a ${dataBR(p.ate)}` : '—');

export const CCI = {
  cnpj: 'CNPJ 57.268.175/0001-00',
  endereco: ['Rua Humaitá, Divino Espírito Santo', 'Vila Velha · ES · 29.107-250'],
  contato: '+55 (27) 99925-0088 · contato@cci.app.br',
  web: 'cci.app.br · @cci.consultoria',
};

// ─── Fonte e logo (carregados uma vez, sob demanda) ─────────────
const FONTES = [['SoraLight', 'Sora-Light.ttf'], ['Sora', 'Sora-Regular.ttf'], ['SoraSemi', 'Sora-SemiBold.ttf']];
let recursosPromessa = null;

function paraBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function carregarRecursosPdf(base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/') {
  if (!recursosPromessa) {
    recursosPromessa = (async () => {
      const bin = async (p) => {
        const r = await fetch(`${base}${p}`);
        if (!r.ok) throw new Error(`${p}: ${r.status}`);
        return new Uint8Array(await r.arrayBuffer());
      };
      const [logo, ...fontes] = await Promise.all([bin('logo-cci-landing.png'), ...FONTES.map(([, arq]) => bin(`fonts/pdf/${arq}`))]);
      return {
        logo: { dataUrl: `data:image/png;base64,${paraBase64(logo)}`, proporcao: 985 / 339 },
        fontes: FONTES.map(([nome, arq], i) => ({ nome, arq, b64: paraBase64(fontes[i]) })),
      };
    })().catch((e) => { console.warn('[pdf] sem fonte/logo da marca:', e.message); recursosPromessa = null; return {}; });
  }
  return recursosPromessa;
}

/**
 * Monta o PDF (jsPDF) do demonstrativo.
 * d: cálculo (calcularDemonstrativo) ou `dados` de um demonstrativo emitido.
 * cab: { empresa, cnpj, rede }. emitido: { em, por } quando já foi emitido.
 * somente: null = demonstrativo + relação das notas (anexo); 'titulos' = só a relação
 *          dos títulos cobrados (documento à parte, para quando o cliente pedir).
 * libs/recursos: injetáveis (prévia fora do navegador).
 */
export async function montarPdfDemonstrativo(d, cab, emitido = null, { somente = null, libs = null, recursos = null } = {}) {
  const soTitulos = somente === 'titulos';
  const [{ default: jsPDF }, { default: autoTable }] = libs || await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const rec = recursos || await carregarRecursosPdf();
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const L = 48, R = W - 48, CW = R - L;
  const TOPO = 112, BASE = H - 72;

  // Fontes: Sora (leve / normal / semi) ou Helvetica
  const temSora = !!rec.fontes?.length;
  if (temSora) rec.fontes.forEach(f => { doc.addFileToVFS(f.arq, f.b64); doc.addFont(f.arq, f.nome, 'normal'); });
  const FAM = temSora ? { leve: ['SoraLight', 'normal'], normal: ['Sora', 'normal'], semi: ['SoraSemi', 'normal'] }
    : { leve: ['helvetica', 'normal'], normal: ['helvetica', 'normal'], semi: ['helvetica', 'bold'] };
  const fonte = (estilo, tam, cor = GRAF) => { doc.setFont(...FAM[estilo]); doc.setFontSize(tam); doc.setTextColor(...cor); };
  const texto = (t, x, y, opts = {}) => { doc.setCharSpace(opts.espaco || 0); doc.text(String(t ?? ''), x, y, opts); doc.setCharSpace(0); };
  const fio = (x1, y1, x2, y2, cor = LINHA, larg = 0.5) => { doc.setDrawColor(...cor); doc.setLineWidth(larg); doc.line(x1, y1, x2, y2); };

  // Seção: rótulo em caixa alta + fio até a margem
  const secao = (t, y) => {
    fonte('semi', 7.5, PET);
    texto(t.toUpperCase(), L, y, { espaco: 1 });
    doc.setCharSpace(1); const larg = doc.getTextWidth(t.toUpperCase()); doc.setCharSpace(0);
    fio(L + larg + 10, y - 2.5, R, y - 2.5);
    return y + 10;
  };

  // Tabela no padrão do documento: sem fundo, fios finos
  const tabela = (opts) => {
    autoTable(doc, {
      theme: 'plain',
      margin: { left: L, right: L, top: TOPO, bottom: H - BASE + 10 },
      styles: { font: FAM.normal[0], fontStyle: FAM.normal[1], fontSize: 8, textColor: GRAF, cellPadding: { top: 4.6, bottom: 4.6, left: 4, right: 4 }, valign: 'middle' },
      headStyles: { font: FAM.semi[0], fontStyle: FAM.semi[1], fontSize: 6.5, textColor: CINZA, cellPadding: { top: 4, bottom: 5, left: 4, right: 4 } },
      footStyles: { font: FAM.semi[0], fontStyle: FAM.semi[1], fontSize: 8.5, textColor: AZUL },
      didParseCell: (c) => { if (c.section === 'head') c.cell.text = c.cell.text.map(s => s.toUpperCase()); },
      didDrawCell: (c) => {
        const { x, y, width, height } = c.cell;
        if (c.section === 'head') fio(x, y + height, x + width, y + height, CINZA_CL, 0.6);
        else if (c.section === 'body') fio(x, y + height, x + width, y + height, LINHA, 0.4);
        else if (c.section === 'foot') fio(x, y, x + width, y, AZUL, 0.7);
      },
      ...opts,
    });
    return doc.lastAutoTable.finalY;
  };
  const dir = (t) => ({ content: t, styles: { halign: 'right' } });
  const centro = (t) => ({ content: t, styles: { halign: 'center' } });
  const garantirEspaco = (y, precisa) => { if (y + precisa <= BASE) return y; doc.addPage(); return TOPO; };

  if (!soTitulos) {
  // ─── Página 1: identificação ───────────────────────────────────
  fonte('semi', 7.5, PET);
  texto('DEMONSTRATIVO DE COBRANÇA · BPO FINANCEIRO', L, TOPO, { espaco: 1.2 });
  fonte('semi', 21, AZUL);
  texto(mesPorExtenso(d.competencia), L, TOPO + 26);

  // Situação: emitido ou prévia
  if (emitido?.em) {
    fonte('leve', 7.5, CINZA);
    texto(`Emitido em ${new Date(emitido.em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`, R, TOPO, { align: 'right' });
    if (emitido.por) texto(`por ${emitido.por}`, R, TOPO + 11, { align: 'right' });
  } else {
    fonte('semi', 6.5, [146, 104, 0]);
    doc.setCharSpace(1); const lp = doc.getTextWidth('PRÉVIA') + 16; doc.setCharSpace(0);
    doc.setDrawColor(...AMAR); doc.setLineWidth(0.8); doc.setFillColor(254, 243, 214);
    doc.roundedRect(R - lp, TOPO - 9, lp, 14, 7, 7, 'FD');
    texto('PRÉVIA', R - lp / 2, TOPO + 0.5, { align: 'center', espaco: 1 });
    fonte('leve', 7, CINZA_CL);
    texto('Ainda não emitido', R, TOPO + 17, { align: 'right' });
  }

  // Dados: contratante, apuração das notas, mês das contas
  let y = TOPO + 54;
  const colW = CW / 3;
  const bloco = (x, rotulo, linhas) => {
    fonte('semi', 6.3, CINZA_CL); texto(rotulo.toUpperCase(), x, y, { espaco: 0.8 });
    let yy = y + 13;
    linhas.forEach(([estilo, t], i) => {
      fonte(estilo, i === 0 ? 9 : 7.8, i === 0 ? GRAF : CINZA);
      doc.splitTextToSize(String(t || ''), colW - 14).slice(0, 2).forEach(l => { texto(l, x, yy); yy += i === 0 ? 11.5 : 10; });
    });
    return yy;
  };
  const fimDados = Math.max(
    bloco(L, 'Contratante', [['normal', cab.empresa || '—'], ['leve', cab.cnpj ? `CNPJ ${cab.cnpj}` : (cab.rede || '')]]),
    bloco(L + colW, 'Apuração de notas e títulos', [['normal', intervalo(d.periodo)], ['leve', `${d.periodo?.dias || 0} dias`]]),
    bloco(L + 2 * colW, 'Contas bancárias e parcela fixa', [['normal', intervalo(d.mes || d.periodo)], ['leve', 'mês civil da competência']]),
  );

  y = fimDados + 22;

  // ─── Detalhamento ──────────────────────────────────────────────
  y = secao('Parcela fixa', garantirEspaco(y, 80));
  y = tabela({
    startY: y,
    head: [['Serviço', dir(d.fixa.proporcional ? `Proporcional (${d.fixa.dias_servico} de ${d.fixa.dias_mes} dias)` : 'Valor mensal')]],
    body: d.fixa.itens.length ? d.fixa.itens.map(i => [i.descricao, formatCurrency(i.valor)]) : [['Sem parcela fixa nesta competência', formatCurrency(0)]],
    foot: [['Total da parcela fixa', dir(formatCurrency(d.fixa.total))]],
    columnStyles: { 1: { halign: 'right', cellWidth: 150 } },
  });

  y = secao('Contas bancárias conciliadas', garantirEspaco(y + 22, 80));
  y = tabela({
    startY: y,
    head: [['Banco', 'Agência', 'Conta', 'Tipo', centro('Dias no mês'), dir('Preço'), dir('Valor')]],
    body: d.contas.length
      ? d.contas.map(c => [c.banco, c.agencia, c.conta, rotuloTipoConta(c.tipo), `${c.dias} de ${c.dias_mes ?? c.dias_periodo}`, formatCurrency(c.preco), formatCurrency(c.valor)])
      : [[{ content: 'Nenhuma conta no mês', colSpan: 7, styles: { textColor: CINZA } }]],
    foot: [[{ content: 'Total das contas bancárias', colSpan: 6 }, dir(formatCurrency(d.total_contas))]],
    columnStyles: { 4: { halign: 'center' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
  });

  y = secao('Serviços por volume', garantirEspaco(y + 22, 80));
  const volume = [['Notas lançadas pela CCI', String(d.notas.quantidade), formatCurrency(d.notas.preco), formatCurrency(d.notas.total)]];
  // Títulos sem nota (275/276): serviços marcados × outras contas
  const dv = divisaoTitulos(d.titulos);
  if (dv) {
    volume.push(['Notas de serviços lançados', String(dv.servicos.quantidade), formatCurrency(d.titulos.preco), formatCurrency(dv.servicos.total)]);
    volume.push(['Outras contas', String(dv.outras.quantidade), formatCurrency(d.titulos.preco), formatCurrency(dv.outras.total)]);
  }
  y = tabela({
    startY: y,
    head: [['Serviço', centro('Quantidade'), dir('Preço unitário'), dir('Valor')]],
    body: volume,
    foot: [[{ content: 'Total por volume', colSpan: 3 }, dir(formatCurrency(d.notas.total + (d.titulos?.quantidade ? d.titulos.total : 0)))]],
    columnStyles: { 1: { halign: 'center', cellWidth: 70 }, 2: { halign: 'right', cellWidth: 90 }, 3: { halign: 'right', cellWidth: 90 } },
  });

  // Total da competência: uma linha simples, fio grosso acima
  y = garantirEspaco(y + 16, 30);
  fio(L, y, R, y, AZUL, 1);
  fonte('semi', 10.5, AZUL);
  texto('Total da competência', L + 4, y + 18);
  texto(formatCurrency(d.total), R - 4, y + 18, { align: 'right' });
  y += 26;

  // Observações
  fonte('leve', 7.3, CINZA);
  const obs = [
    'A CONTRATANTE tem 10 (dez) dias do envio deste demonstrativo para contestar, pagando no vencimento a parte não contestada.',
    d.notas.lista?.length ? 'A relação das notas lançadas segue em anexo.' : null,
    'Contratada: CCI Consultoria e Assessoria Inteligente Ltda · CNPJ 57.268.175/0001-00.',
  ].filter(Boolean).flatMap(t => doc.splitTextToSize(t, CW));
  y = garantirEspaco(y + 20, 12 + obs.length * 10);
  fio(L, y, L + 18, y, AMAR, 1.4);
  fonte('leve', 7.3, CINZA);
  let yo = y + 12;
  obs.forEach(l => { texto(l, L, yo); yo += 10; });
  }

  // ─── Anexos ────────────────────────────────────────────────────
  // Demonstrativo: só a relação das notas. Títulos: documento à parte (somente = 'titulos').
  let paginaLivre = soTitulos; // no documento só de títulos, a 1ª página ainda está vazia
  const anexo = (num, tituloAnexo, sub) => {
    if (paginaLivre) paginaLivre = false; else doc.addPage();
    fonte('semi', 7.5, PET); texto(num ? `ANEXO ${num}` : `RELAÇÃO COMPLEMENTAR · ${mesPorExtenso(d.competencia).toUpperCase()}`, L, TOPO, { espaco: 1.2 });
    fonte('semi', 14, AZUL); texto(tituloAnexo, L, TOPO + 20);
    fonte('leve', 8, CINZA); texto(sub, L, TOPO + 34);
    return TOPO + 50;
  };
  let nAnexo = 0;
  const notas = soTitulos ? [] : linhasNotas(d.notas.lista);
  if (notas.length) {
    const yN = anexo(['I', 'II'][nAnexo++], 'Relação das notas lançadas pela CCI',
      `${notas.length} nota(s) · apuração de ${intervalo(d.periodo)} · ${formatCurrency(d.notas.preco)} por nota`);
    tabela({
      startY: yN,
      styles: { font: FAM.normal[0], fontStyle: FAM.normal[1], fontSize: 7.2, textColor: GRAF, cellPadding: { top: 4, bottom: 4, left: 3, right: 3 } },
      head: [['Nº NF', 'Fornecedor', 'Emissão', 'Lançamento', 'Lançada por', dir('Valor da nota')]],
      body: notas.map(n => [n.numero, n.fornecedor, n.emissao, n.lancamento, n.lancado_por || '—', formatCurrency(n.valor)]),
      columnStyles: { 0: { cellWidth: 48 }, 2: { cellWidth: 54 }, 3: { cellWidth: 60 }, 4: { cellWidth: 90 }, 5: { halign: 'right', cellWidth: 70 } },
    });
  }
  if (soTitulos && d.titulos?.lista?.length) {
    const yT = anexo(null, 'Relação dos títulos lançados pela CCI sem nota de entrada',
      `${d.titulos.lista.length} título(s) · apuração de ${intervalo(d.periodo)} · ${formatCurrency(d.titulos.preco)} por título`);
    tabela({
      startY: yT,
      styles: { font: FAM.normal[0], fontStyle: FAM.normal[1], fontSize: 7.2, textColor: GRAF, cellPadding: { top: 4, bottom: 4, left: 3, right: 3 } },
      head: [['Título', 'Fornecedor', 'Descrição', 'Tipo', 'Lançamento', dir('Valor do título')]],
      body: d.titulos.lista.map(t => [
        `${t.numero || t.referencia}${t.parcelas && t.parcelas !== '1' ? ` (${t.parcela}/${t.parcelas})` : ''}`,
        t.fornecedor, t.descricao, t.servico ? 'Serviço' : 'Outras contas', dataBR(t.data_lancamento), formatCurrency(t.valor),
      ]),
      columnStyles: { 0: { cellWidth: 66 }, 3: { cellWidth: 62 }, 4: { cellWidth: 58 }, 5: { halign: 'right', cellWidth: 70 } },
    });
  }

  // ─── Cabeçalho e rodapé (papel timbrado) em todas as páginas ───
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    // Cabeçalho
    if (rec.logo) doc.addImage(rec.logo.dataUrl, 'PNG', L, 36, 30 * rec.logo.proporcao, 30);
    else { fonte('semi', 18, PET); texto('CCI', L, 60); }
    fonte('leve', 7.3, CINZA);
    texto(CCI.cnpj, R, 44, { align: 'right' });
    texto(CCI.endereco[0], R, 54, { align: 'right' });
    texto(CCI.endereco[1], R, 64, { align: 'right' });
    fio(L, 84, R, 84, LINHA, 0.5);
    fio(L, 84, L + 34, 84, AMAR, 1.6);
    // Rodapé
    const yr = H - 62;
    fio(L, yr, R, yr, LINHA, 0.5);
    if (rec.logo) doc.addImage(rec.logo.dataUrl, 'PNG', L, yr + 12, 15 * rec.logo.proporcao, 15);
    fonte('leve', 6.8, CINZA_CL);
    const emp = String(cab.empresa || '');
    texto(`${emp.length > 38 ? `${emp.slice(0, 37)}…` : emp} · ${rotuloComp(d.competencia)} · página ${i} de ${total}`, L + 64, yr + 23);
    fonte('normal', 7, GRAF); texto(CCI.contato, R, yr + 18, { align: 'right' });
    fonte('normal', 7, PET); texto(CCI.web, R, yr + 28, { align: 'right' });
    fio(R - 26, H - 22, R, H - 22, AMAR, 1.6);
  }
  doc.setProperties({ title: `${soTitulos ? 'Relação dos títulos' : 'Demonstrativo de cobrança'} · ${cab.empresa || ''} · ${rotuloComp(d.competencia)}`, author: 'CCI Consultoria Inteligente', creator: 'Portal CCI' });
  return doc;
}

const nomeArquivo = (cab) => String(cab.empresa || 'empresa').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase();

export async function baixarPdfDemonstrativo(d, cab, emitido = null) {
  const doc = await montarPdfDemonstrativo(d, cab, emitido);
  doc.save(`demonstrativo-cobranca-${nomeArquivo(cab)}-${d.competencia}.pdf`);
}

// Relação dos títulos cobrados, à parte do demonstrativo (quando o cliente pedir)
export async function baixarPdfRelacaoTitulos(d, cab) {
  if (!d.titulos?.lista?.length) throw new Error('Nenhum título cobrado nesta competência.');
  const doc = await montarPdfDemonstrativo(d, cab, null, { somente: 'titulos' });
  doc.save(`titulos-cobrados-${nomeArquivo(cab)}-${d.competencia}.pdf`);
}
