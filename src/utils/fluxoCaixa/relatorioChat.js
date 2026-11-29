// Renderiza os relatórios pedidos no chat de IA do Fluxo de Caixa.
// Recebe o relatório JÁ RESOLVIDO (resolverRelatorio em fluxoChatIaService):
//   { formato, titulo, subtitulo, periodo, nomeArquivo, geradoEm,
//     secoes: [{ titulo, texto, tabela: { colunas: [{titulo, formato}], linhas, estilos? } }] }
// formato da coluna: texto | moeda | numero | percentual (já em %) | data (ISO)
// estilos (opcional, por linha): grupo | subtotal | resultado | conta

import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const pad = (n) => String(n).padStart(2, '0');
const agoraBr = (iso) => { const d = iso ? new Date(iso) : new Date(); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const isoBr = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v ?? ''); };

function formatar(v, formato) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  switch (formato) {
    case 'moeda': return Number.isFinite(n) ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : String(v);
    case 'numero': return Number.isFinite(n) ? n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : String(v);
    case 'percentual': return Number.isFinite(n) ? `${n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : String(v);
    case 'data': return isoBr(v);
    default: return String(v);
  }
}

// Markdown simples → texto corrido (PDF/Excel não renderizam Markdown)
function textoPlano(md) {
  return String(md || '')
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .trim();
}

// Helvetica do jsPDF é WinAnsi: troca o que não existe lá.
const pdfSafe = (s) => String(s ?? '')
  .replace(/[−–—]/g, '-').replace(/•/g, '-').replace(/…/g, '...')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/›/g, '>')
  .split('').filter(ch => { const c = ch.charCodeAt(0); return c === 9 || c === 10 || c === 13 || (c >= 32 && c <= 126) || (c >= 160 && c <= 255); }).join('');

// ─── XLSX ───────────────────────────────────────────────────────────────
const FMT_XLSX = { moeda: '"R$" #,##0.00;[Red]-"R$" #,##0.00', numero: '#,##0.##', percentual: '0.0"%"' };

function nomeAba(titulo, usados) {
  let base = String(titulo || 'Tabela').replace(/[[\]*?/\\:]/g, ' ').trim().slice(0, 28) || 'Tabela';
  let nome = base, i = 2;
  while (usados.has(nome.toLowerCase())) nome = `${base.slice(0, 26)} ${i++}`;
  usados.add(nome.toLowerCase());
  return nome;
}

function gerarXlsx(rel) {
  const wb = XLSX.utils.book_new();
  const usados = new Set();

  // Aba "Resumo": cabeçalho + seções de texto (e índice das tabelas)
  const resumo = [[rel.titulo], [rel.subtitulo || ''], [rel.periodo ? `Período: ${rel.periodo}` : ''], [`Gerado em ${agoraBr(rel.geradoEm)} · CCI`], []];
  rel.secoes.forEach(s => {
    if (!s.texto && s.tabela) return;
    resumo.push([s.titulo]);
    textoPlano(s.texto).split('\n').forEach(l => resumo.push([l]));
    if (s.tabela) resumo.push([`(tabela na aba "${s.titulo}")`]);
    resumo.push([]);
  });
  const temTexto = rel.secoes.some(s => s.texto);
  if (temTexto || !rel.secoes.some(s => s.tabela)) {
    const ws = XLSX.utils.aoa_to_sheet(resumo);
    ws['!cols'] = [{ wch: 110 }];
    XLSX.utils.book_append_sheet(wb, ws, nomeAba('Resumo', usados));
  }

  rel.secoes.filter(s => s.tabela).forEach(s => {
    const { colunas, linhas } = s.tabela;
    const topo = [[s.titulo], [rel.subtitulo || rel.titulo], []];
    const aoa = [...topo, colunas.map(c => c.titulo),
      ...linhas.map(l => colunas.map((c, j) => {
        const v = l[j];
        if (['moeda', 'numero', 'percentual'].includes(c.formato)) { const n = num(v); return Number.isFinite(n) ? n : (v ?? ''); }
        if (c.formato === 'data') return isoBr(v);
        return v ?? '';
      }))];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const lin0 = topo.length + 1;
    colunas.forEach((c, j) => {
      const z = FMT_XLSX[c.formato];
      if (!z) return;
      for (let i = 0; i < linhas.length; i++) {
        const ref = XLSX.utils.encode_cell({ r: lin0 + i, c: j });
        if (ws[ref] && ws[ref].t === 'n') ws[ref].z = z;
      }
    });
    ws['!cols'] = colunas.map((c, j) => {
      const max = Math.max(String(c.titulo).length, ...linhas.slice(0, 500).map(l => formatar(l[j], c.formato).length));
      return { wch: Math.min(Math.max(10, max + 2), 60) };
    });
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: topo.length, c: 0 }, e: { r: topo.length + linhas.length, c: colunas.length - 1 } }) };
    XLSX.utils.book_append_sheet(wb, ws, nomeAba(s.titulo, usados));
  });

  XLSX.writeFile(wb, rel.nomeArquivo);
}

// ─── PDF ────────────────────────────────────────────────────────────────
const COR = {
  teal: [15, 118, 110], tealClaro: [240, 253, 250], tealMedio: [204, 251, 241],
  ambar: [252, 182, 25], texto: [25, 26, 28], cinza: [108, 117, 125], linha: [226, 223, 215], sub: [241, 245, 249],
};

function gerarPdf(rel) {
  const maxCols = Math.max(0, ...rel.secoes.map(s => s.tabela?.colunas.length || 0));
  const paisagem = maxCols > 6;
  const doc = new jsPDF({ orientation: paisagem ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;
  const util = W - 2 * M;

  // Cabeçalho (1ª página)
  doc.setFillColor(...COR.teal); doc.rect(0, 0, W, 3, 'F');
  doc.setFillColor(...COR.ambar); doc.rect(M, 9, 3, 12, 'F');
  doc.setTextColor(...COR.texto); doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
  doc.text(pdfSafe(rel.titulo), M + 6, 15, { maxWidth: util - 6 });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...COR.cinza);
  const sub = [rel.subtitulo, rel.periodo ? `Período: ${rel.periodo}` : ''].filter(Boolean).join('  ·  ');
  if (sub) doc.text(pdfSafe(sub), M + 6, 20.5, { maxWidth: util - 6 });
  doc.setDrawColor(...COR.linha); doc.setLineWidth(0.3); doc.line(M, 26, W - M, 26);
  let y = 32;

  const garantir = (alt) => { if (y + alt > H - 16) { doc.addPage(); y = 16; } };

  rel.secoes.forEach(s => {
    garantir(14);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(...COR.teal);
    doc.text(pdfSafe(s.titulo), M, y); y += 5.5;

    if (s.texto) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...COR.texto);
      textoPlano(s.texto).split('\n').forEach(par => {
        if (!par.trim()) { y += 2; return; }
        const linhas = doc.splitTextToSize(pdfSafe(par), util);
        linhas.forEach(l => { garantir(5); doc.text(l, M, y); y += 4.4; });
        y += 1;
      });
      y += 2;
    }

    if (s.tabela) {
      const { colunas, linhas, estilos } = s.tabela;
      const alinhaDir = colunas.map(c => ['moeda', 'numero', 'percentual'].includes(c.formato));
      autoTable(doc, {
        startY: y,
        margin: { left: M, right: M, bottom: 16, top: 14 },
        head: [colunas.map(c => pdfSafe(c.titulo))],
        body: linhas.map(l => colunas.map((c, j) => pdfSafe(formatar(l[j], c.formato)))),
        theme: 'plain',
        styles: { font: 'helvetica', fontSize: colunas.length > 9 ? 6.6 : 7.8, cellPadding: { top: 1.3, bottom: 1.3, left: 1.6, right: 1.6 }, textColor: COR.texto, overflow: 'linebreak' },
        headStyles: { fillColor: COR.tealClaro, textColor: COR.teal, fontStyle: 'bold', lineWidth: { bottom: 0.4 }, lineColor: COR.teal },
        alternateRowStyles: { fillColor: [250, 250, 252] },
        columnStyles: Object.fromEntries(colunas.map((c, j) => [j, alinhaDir[j] ? { halign: 'right', cellWidth: 'wrap' } : {}])),
        didParseCell: (d) => {
          if (d.section === 'head' && alinhaDir[d.column.index]) d.cell.styles.halign = 'right';
          if (d.section !== 'body') return;
          const est = estilos?.[d.row.index];
          if (est === 'grupo') { d.cell.styles.fontStyle = 'bold'; }
          if (est === 'subtotal') { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fillColor = COR.sub; }
          if (est === 'resultado') { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fillColor = COR.tealMedio; }
          if (alinhaDir[d.column.index] && Number(linhas[d.row.index]?.[d.column.index]) < 0) d.cell.styles.textColor = [185, 28, 28];
        },
      });
      y = doc.lastAutoTable.finalY + 7;
    }
  });

  // Rodapé em todas as páginas
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setDrawColor(...COR.linha); doc.setLineWidth(0.3); doc.line(M, H - 11, W - M, H - 11);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...COR.cinza);
    doc.text(pdfSafe(`CCI · ${rel.rodape || 'Fluxo de Caixa'} · gerado com IA em ${agoraBr(rel.geradoEm)}`), M, H - 7);
    doc.text(`Página ${p} de ${total}`, W - M, H - 7, { align: 'right' });
  }
  doc.save(rel.nomeArquivo);
}

// ─── Spec da IA → relatório resolvido (comum aos chats: Fluxo, DRE…) ─────
// `tabelaDaFonte(fonte)` resolve as seções com `fonte` (números exatos do
// relatório, sem a IA redigitar). Erros sobem pra IA corrigir o pedido.
export function resolverRelatorioChat(spec = {}, { tabelaDaFonte, tituloPadrao = 'Relatório', subtituloPadrao = '', periodo = '', rodape = '' } = {}) {
  const formato = spec.formato === 'pdf' ? 'pdf' : spec.formato === 'xlsx' ? 'xlsx' : null;
  if (!formato) throw new Error('formato deve ser "xlsx" ou "pdf".');
  if (!Array.isArray(spec.secoes) || !spec.secoes.length) throw new Error('O relatório precisa de ao menos uma seção.');
  let totalLinhas = 0;
  const secoes = spec.secoes.map((s, i) => {
    let tabela = null;
    if (s.fonte?.tipo) tabela = tabelaDaFonte(s.fonte);
    else if (s.tabela) {
      const colunas = (s.tabela.colunas || []).map(c => ({ titulo: String(c.titulo ?? ''), formato: c.formato || 'texto' }));
      if (!colunas.length) throw new Error(`Seção ${i + 1}: tabela sem colunas.`);
      const linhas = (s.tabela.linhas || []).map(l => colunas.map((_, j) => (Array.isArray(l) ? l[j] ?? null : null)));
      tabela = { colunas, linhas };
    }
    if (!tabela && !s.texto) throw new Error(`Seção ${i + 1} ("${s.titulo}") está vazia: informe texto, fonte ou tabela.`);
    totalLinhas += tabela?.linhas.length || 0;
    return { titulo: String(s.titulo || `Seção ${i + 1}`), texto: s.texto ? String(s.texto) : '', tabela };
  });
  const titulo = String(spec.titulo || tituloPadrao);
  const base = String(spec.nome_arquivo || titulo).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._ -]/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'relatorio';
  return {
    id: `rel-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    formato, titulo, subtitulo: String(spec.subtitulo || subtituloPadrao || ''), periodo, rodape,
    nomeArquivo: `${base}.${formato}`, secoes, totalLinhas, geradoEm: new Date().toISOString(),
  };
}

export function baixarRelatorio(rel) {
  if (rel.formato === 'xlsx') gerarXlsx(rel);
  else gerarPdf(rel);
}
