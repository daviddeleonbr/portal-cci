// Exportação dos Acessos (login/senha/contrassenha) em PDF paisagem e Excel,
// organizados por empresa: primeiro o que vale para a rede toda, depois cada
// empresa em ordem alfabética. Marca da CCI (mesma fonte/logo/cores do PDF de
// cobrança). Exporta exatamente a lista recebida — a tela manda o que está filtrado,
// e os filtros saem escritos no documento.

import { AMAR, AZUL, CCI, CINZA, CINZA_CL, GRAF, LINHA, PET, carregarRecursosPdf } from './cobrancaBpoPdf';
import { formatarCnpj } from './nfCertificadoUso';

const PET_CL = [231, 243, 241]; // faixa da empresa
const AVISO = 'Confidencial: este arquivo contém senhas.';
const comparar = (a, b) => String(a || '').localeCompare(String(b || ''), 'pt-BR', { numeric: true, sensitivity: 'base' });
const plural = (n, s, p = `${s}s`) => `${n} ${n === 1 ? s : p}`;
const nomeCliente = (c) => c?.razao_social || c?.nome || '';
const cnpjDe = (c) => (c?.cnpj ? formatarCnpj(String(c.cnpj).replace(/\D/g, '')) : '');

// Link clicável só quando é um endereço http(s) válido (e cabe no limite do Excel)
export function urlSegura(u) {
  if (!u) return null;
  const t = String(u).trim();
  try {
    const x = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return x.href.length <= 2000 ? x.href : null;
  } catch { return null; }
}
// Endereço curto para ler; o link completo continua no clique
export function urlCurta(u, max = 60) {
  const t = String(u || '').trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

// [{ chave, nome, cnpj, detalhe, acessos }] — rede toda primeiro, depois as empresas
export function agruparPorEmpresa(acessos, clientes = []) {
  const porId = new Map(clientes.map(c => [c.id, c]));
  const m = new Map();
  acessos.forEach(a => {
    const k = a.cliente_id || 'rede';
    if (!m.has(k)) {
      const c = porId.get(a.cliente_id) || a.cliente;
      m.set(k, a.cliente_id
        ? { chave: k, nome: nomeCliente(c) || 'Empresa sem nome', cnpj: cnpjDe(c), detalhe: '', acessos: [] }
        : { chave: k, nome: 'Toda a rede', cnpj: '', detalhe: 'vale para todas as empresas', acessos: [] });
    }
    m.get(k).acessos.push(a);
  });
  const grupos = [...m.values()];
  grupos.forEach(g => g.acessos.sort((a, b) => comparar(a.plataforma, b.plataforma) || comparar(a.login, b.login)));
  return grupos.sort((a, b) => (b.chave === 'rede') - (a.chave === 'rede') || comparar(a.nome, b.nome) || comparar(a.cnpj, b.cnpj));
}

const contagem = (acessos, grupos) => {
  const empresas = grupos.filter(g => g.chave !== 'rede').length;
  return [plural(acessos.length, 'acesso'), empresas ? plural(empresas, 'empresa') : null].filter(Boolean).join(' em ');
};
const geradoEm = (d) => `Gerado em ${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
const dataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');

/**
 * PDF em paisagem. dados: { acessos, clientes, rede, filtros: [texto], rotCategoria: (k) => texto }
 * libs/recursos: injetáveis (testes e prévia fora do navegador).
 */
export async function montarPdfAcessos({ acessos, clientes, rede, filtros = [], rotCategoria = (k) => k, agora = new Date() }, { libs = null, recursos = null } = {}) {
  const [{ default: jsPDF }, { default: autoTable }] = libs || await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const rec = recursos || await carregarRecursosPdf();
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const L = 36, R = W - 36, CW = R - L, TOPO = 102, BASE = H - 46;
  const PAD = 6, MONO = 8.6;

  const temSora = !!rec.fontes?.length;
  if (temSora) rec.fontes.forEach(f => { doc.addFileToVFS(f.arq, f.b64); doc.addFont(f.arq, f.nome, 'normal'); });
  const FAM = temSora ? { leve: ['SoraLight', 'normal'], normal: ['Sora', 'normal'], semi: ['SoraSemi', 'normal'] }
    : { leve: ['helvetica', 'normal'], normal: ['helvetica', 'normal'], semi: ['helvetica', 'bold'] };
  const fonte = (estilo, tam, cor = GRAF) => { doc.setFont(...FAM[estilo]); doc.setFontSize(tam); doc.setTextColor(...cor); };
  const fio = (x1, y1, x2, y2, cor = LINHA, larg = 0.5) => { doc.setDrawColor(...cor); doc.setLineWidth(larg); doc.line(x1, y1, x2, y2); };
  const est = (nome, extra) => ({ font: FAM[nome][0], fontStyle: FAM[nome][1], ...extra });
  // Login/senha em fonte de largura fixa: 0/O e l/1 não se confundem. Fora do
  // latin-1 a Courier do PDF trocaria a letra, então esse valor sai na fonte da marca.
  const mono = (t) => (/^[\x20-\x7e\xa0-\xff]*$/.test(t) ? { font: 'courier', fontStyle: 'bold', fontSize: MONO } : { fontSize: 8 });

  const grupos = agruparPorEmpresa(acessos, clientes);
  const tem = (campo) => acessos.some(a => String(a[campo] || '').trim());

  // Colunas: login e senhas na medida do conteúdo; a última de texto livre fica com a sobra.
  // Contrassenha e site só aparecem quando alguém tem; a observação vai embaixo do acesso, na largura toda.
  const medida = (campo, min, max) => {
    doc.setFont('courier', 'bold'); doc.setFontSize(MONO);
    return Math.min(max, Math.max(min, ...acessos.map(a => doc.getTextWidth(String(a[campo] || '')) + 2 * PAD + 2)));
  };
  const colunas = [
    { k: 'plataforma', rot: 'Plataforma', larg: 126 },
    { k: 'login', rot: 'Login', larg: medida('login', 80, 236) },
    { k: 'senha', rot: 'Senha', larg: medida('senha', 72, 112) },
    tem('contrassenha') && { k: 'contrassenha', rot: 'Contrassenha', larg: medida('contrassenha', 78, 112) },
    tem('url') && { k: 'url', rot: 'Site', larg: 0 },
    { k: 'updated_at', rot: 'Atualizado', larg: 74 },
  ].filter(Boolean);
  const elastica = colunas.find(c => c.k === 'url') || colunas[0];
  elastica.larg = CW - colunas.filter(c => c !== elastica).reduce((s, c) => s + c.larg, 0);

  const celula = (a, k) => {
    if (k === 'plataforma') return { content: `${a.plataforma}\n${rotCategoria(a.categoria)}`, styles: est('semi', { fontSize: 8.6, textColor: AZUL }) };
    if (k === 'url') return { content: urlCurta(a.url, 64) || '—', styles: { fontSize: 7.2, textColor: a.url ? PET : CINZA_CL } };
    if (k === 'updated_at') return { content: [a.updated_at && dataHora(a.updated_at), a.atualizado_por_nome].filter(Boolean).join('\n'), styles: est('leve', { fontSize: 6.8, textColor: CINZA }) };
    const v = String(a[k] || '');
    return v ? { content: v, styles: mono(v) } : { content: '—', styles: { textColor: CINZA_CL } };
  };

  // Observação: a linha do acesso ganha espaço embaixo (padding) e o texto é desenhado ali
  const ALT_OBS = 10;
  const linhasObs = (a) => {
    const t = String(a.observacao || '').trim();
    if (!t) return [];
    fonte('leve', 7.6);
    return t.split(/\r?\n/).flatMap(l => doc.splitTextToSize(l, CW - 4 * PAD));
  };

  let y = TOPO;
  grupos.forEach((g) => {
    const obs = g.acessos.map(linhasObs);
    // Empresa pequena não se divide entre páginas; a grande continua na próxima, com a faixa repetida
    const alt = 24 + obs.reduce((t, o) => t + 31 + o.length * ALT_OBS, 0);
    if (y > TOPO && y + (alt <= (BASE - TOPO) * 0.6 ? alt : 70) > BASE) { doc.addPage(); y = TOPO; }
    autoTable(doc, {
      startY: y, theme: 'plain', tableWidth: CW, rowPageBreak: 'avoid', showHead: 'everyPage',
      margin: { left: L, right: L, top: TOPO, bottom: H - BASE },
      styles: est('normal', { fontSize: 8, textColor: GRAF, cellPadding: { top: 5, bottom: 5, left: PAD, right: PAD }, valign: 'top' }),
      columnStyles: Object.fromEntries(colunas.map((c, i) => [i, { cellWidth: c.larg }])),
      head: [[{ content: ' ', colSpan: colunas.length, styles: { fillColor: PET_CL, minCellHeight: 21 } }]],
      body: g.acessos.map((a, i) => colunas.map((c) => {
        const cel = celula(a, c.k);
        return obs[i].length ? { ...cel, styles: { ...cel.styles, cellPadding: { top: 5, bottom: 8 + obs[i].length * ALT_OBS, left: PAD, right: PAD } } } : cel;
      })),
      willDrawCell: (c) => {
        // Categoria sai menor e cinza, embaixo do nome (desenhada em didDrawCell)
        if (c.section === 'body' && colunas[c.column.index].k === 'plataforma') c.cell.text = c.cell.text.slice(0, -1);
      },
      didDrawCell: (c) => {
        const { x, y: cy, width, height } = c.cell;
        if (c.section === 'head') {
          doc.setFillColor(...PET); doc.rect(x, cy, 3, height, 'F');
          const meio = cy + height / 2 + 3;
          fonte('leve', 7.6, CINZA);
          const dir = [g.cnpj && `CNPJ ${g.cnpj}`, plural(g.acessos.length, 'acesso')].filter(Boolean).join('  ·  ');
          doc.text(dir, x + width - PAD - 2, meio, { align: 'right' });
          const sobra = width - doc.getTextWidth(dir) - 40;
          const cont = c.pageNumber > 1 ? 'continuação' : g.detalhe;
          fonte('semi', 9.4, PET);
          const nome = doc.splitTextToSize(g.nome, sobra - (cont ? 110 : 0))[0];
          doc.text(nome, x + 11, meio);
          if (cont) { const xn = x + 11 + doc.getTextWidth(nome) + 8; fonte('leve', 7.6, CINZA); doc.text(cont, xn, meio); }
          return;
        }
        fio(x, cy + height, x + width, cy + height, LINHA, 0.5);
        const { k } = colunas[c.column.index];
        const a = g.acessos[c.row.index];
        if (k === 'plataforma') {
          const lo = obs[c.row.index];
          if (lo.length) {
            const yo = cy + height - 5 - lo.length * ALT_OBS;
            fio(L + PAD + 1, yo, L + PAD + 1, yo + lo.length * ALT_OBS, AMAR, 1.2);
            fonte('leve', 7.6, CINZA);
            lo.forEach((t, i) => doc.text(t, L + 2 * PAD + 1, yo + 7.4 + i * ALT_OBS));
          }
          fonte('leve', 6.8, CINZA);
          doc.text(rotCategoria(a.categoria), x + PAD, cy + 5 + c.cell.text.length * 8.6 * 1.15 + 7);
        } else if (k === 'url' && urlSegura(a.url)) doc.link(x, cy, width, height, { url: urlSegura(a.url) });
      },
    });
    y = doc.lastAutoTable.finalY + 14;
  });

  // Cabeçalho (com o nome das colunas) e rodapé em todas as páginas
  const total = doc.getNumberOfPages();
  const sub = [contagem(acessos, grupos), ...filtros, geradoEm(agora)].join('  ·  ');
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    if (rec.logo) doc.addImage(rec.logo.dataUrl, 'PNG', L, 26, 30 * rec.logo.proporcao, 30, 'logo', 'FAST');
    else { fonte('semi', 18, PET); doc.text('CCI', L, 50); }
    fonte('semi', 14, AZUL); doc.text(`Acessos${rede ? ` · ${rede}` : ''}`, R, 40, { align: 'right' });
    fonte('leve', 7.8, CINZA); doc.text(doc.splitTextToSize(sub, CW - 130)[0], R, 54, { align: 'right' });
    fio(L, 68, R, 68, LINHA, 0.5); fio(L, 68, L + 34, 68, AMAR, 1.6);
    let x = L;
    colunas.forEach(c => { fonte('semi', 6.6, CINZA); doc.setCharSpace(0.6); doc.text(c.rot.toUpperCase(), x + PAD, 88); doc.setCharSpace(0); x += c.larg; });

    fio(L, H - 34, R, H - 34, LINHA, 0.5);
    fonte('normal', 7, GRAF); doc.text(AVISO, L, H - 20);
    fonte('leve', 7, CINZA); doc.text(`Página ${i} de ${total}`, W / 2, H - 20, { align: 'center' });
    fonte('normal', 7, PET); doc.text(CCI.web, R, H - 20, { align: 'right' });
  }
  doc.setProperties({ title: `Acessos${rede ? ` · ${rede}` : ''}`, author: 'CCI Consultoria Inteligente', creator: 'Portal CCI' });
  return doc;
}

// ─── Excel ──────────────────────────────────────────────────────
const hex = (c) => c.map(n => n.toString(16).padStart(2, '0')).join('').toUpperCase();

const ESTILOS = {
  titulo: { tam: 16, negrito: true, cor: hex(AZUL), h: 'left' },
  sub: { tam: 9, cor: hex(CINZA) },
  cab: { tam: 10, negrito: true, cor: 'FFFFFF', fundo: hex(PET), recuo: 1 },
  faixa: { tam: 11, negrito: true, cor: hex(PET), fundo: hex(PET_CL), recuo: 1 },
  faixaDir: { tam: 9, cor: hex(CINZA), fundo: hex(PET_CL), h: 'right', recuo: 1 },
  forte: { negrito: true, cor: hex(AZUL), borda: hex(LINHA), quebra: true, recuo: 1 },
  normal: { borda: hex(LINHA), quebra: true, recuo: 1 },
  cinza: { cor: hex(CINZA), borda: hex(LINHA), quebra: true, recuo: 1 },
  segredo: { fonte: 'Consolas', tam: 11, formato: 'texto', borda: hex(LINHA), quebra: true, recuo: 1 },
  link: { cor: hex(PET), borda: hex(LINHA), recuo: 1 },
  data: { cor: hex(CINZA), formato: 'dataHora', borda: hex(LINHA), recuo: 1 },
};

// .xlsx com duas abas: "Por empresa" (para ler) e "Lista" (uma linha por acesso, com filtro)
export async function montarExcelAcessos({ acessos, clientes, rede, filtros = [], rotCategoria = (k) => k, agora = new Date() }, { logoPng = null } = {}) {
  const { gerarXlsx } = await import('./planilhaXlsx');
  const grupos = agruparPorEmpresa(acessos, clientes);
  const maior = (campo) => Math.max(0, ...acessos.map(a => String(a[campo] || '').length));
  const larg = (campo, min, max) => Math.min(max, Math.max(min, Math.ceil(maior(campo) * 1.25) + 5));
  const COLS = [
    ['Plataforma', larg('plataforma', 24, 36)], ['Categoria', 24], ['Login', larg('login', 22, 62)], ['Senha', larg('senha', 18, 36)],
    ['Contrassenha', larg('contrassenha', 17, 36)], ['Site', 46], ['Observação', 50], ['Atualizado em', 19], ['Atualizado por', 22],
  ];
  const LARG = COLS.map(c => c[1]);
  const LARG_LISTA = [Math.min(60, Math.max(30, ...grupos.map(g => Math.ceil(g.nome.length * 1.35) + 4))), 24, ...LARG];
  const linha = (a) => [
    { v: a.plataforma, s: 'forte' }, { v: rotCategoria(a.categoria), s: 'cinza' }, { v: a.login, s: 'segredo' }, { v: a.senha, s: 'segredo' },
    { v: a.contrassenha, s: 'segredo' }, { v: urlCurta(a.url, 42), s: a.url ? 'link' : 'normal', link: urlSegura(a.url) }, { v: a.observacao, s: 'cinza' },
    { v: a.updated_at ? new Date(a.updated_at) : null, s: 'data' }, { v: a.atualizado_por_nome, s: 'cinza' },
  ];
  // Altura pela célula com mais linhas (estimativa folgada): linhas iguais e nada cortado
  const altura = (cels, larguras) => Math.min(400, Math.max(21, 8 + 13.5 * Math.max(...cels.map((c, i) => {
    if (typeof c.v !== 'string' || c.s === 'link') return 1;
    const porLinha = Math.max(1, Math.floor((larguras[i] - 3) / (c.s === 'segredo' ? 1.2 : 1.05)));
    return c.v.split(/\r?\n/).reduce((n, l) => n + Math.max(1, Math.ceil(l.length / porLinha)), 0);
  }))));
  const cab = (rots) => ({ altura: 24, celulas: rots.map(v => ({ v, s: 'cab' })) });

  // Aba 1: logo + título, cabeçalho congelado, uma faixa por empresa
  const linhas = [
    { altura: 30, celulas: [null, { v: `Acessos${rede ? ` · ${rede}` : ''}`, s: 'titulo' }] },
    { altura: 18, celulas: [null, { v: [contagem(acessos, grupos), ...filtros, geradoEm(agora), AVISO].join('  ·  '), s: 'sub' }] },
    { altura: 6 },
    cab(COLS.map(c => c[0])),
  ];
  const mesclar = ['B1:I1', 'B2:I2'];
  grupos.forEach((g) => {
    linhas.push({ altura: 10 });
    const n = linhas.push({
      altura: 23,
      celulas: COLS.map((_, i) => (i === 0 ? { v: g.detalhe ? `${g.nome} (${g.detalhe})` : g.nome, s: 'faixa' }
        : i === 6 ? { v: [g.cnpj && `CNPJ ${g.cnpj}`, plural(g.acessos.length, 'acesso')].filter(Boolean).join('  ·  '), s: 'faixaDir' } : { s: 'faixa' })),
    });
    mesclar.push(`A${n}:F${n}`, `G${n}:I${n}`);
    g.acessos.forEach((a) => { const cels = linha(a); linhas.push({ altura: altura(cels, LARG), celulas: cels }); });
  });

  const lista = grupos.flatMap(g => g.acessos.map((a) => {
    const cels = [{ v: g.nome, s: 'forte' }, { v: g.cnpj, s: 'cinza' }, ...linha(a)];
    return { altura: altura(cels, LARG_LISTA), celulas: cels };
  }));
  return gerarXlsx({
    titulo: `Acessos${rede ? ` · ${rede}` : ''}`,
    estilos: ESTILOS,
    abas: [
      { nome: 'Por empresa', colunas: LARG, linhas, mesclar, congelar: 4, repetir: 4, rodape: AVISO,
        imagem: logoPng ? { png: logoPng, larg: 116, alt: 40, x: 8, y: 10 } : null },
      { nome: 'Lista', colunas: LARG_LISTA, linhas: [cab(['Empresa', 'CNPJ', ...COLS.map(c => c[0])]), ...lista],
        congelar: 1, repetir: 1, filtro: `A1:K${lista.length + 1}`, rodape: AVISO, corAba: hex(AMAR) },
    ],
  });
}

// ─── Download ───────────────────────────────────────────────────
export function nomeArquivoAcessos(rede, ext, agora = new Date()) {
  const r = String(rede || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  const dia = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
  return `${['acessos', r, dia].filter(Boolean).join('-')}.${ext}`;
}

export async function baixarPdfAcessos(dados) {
  const doc = await montarPdfAcessos(dados);
  doc.save(nomeArquivoAcessos(dados.rede, 'pdf'));
}

export async function baixarExcelAcessos(dados) {
  const { logo } = await carregarRecursosPdf();
  const logoPng = logo ? Uint8Array.from(atob(logo.dataUrl.split(',')[1]), c => c.charCodeAt(0)) : null;
  const bytes = await montarExcelAcessos(dados, { logoPng });
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = nomeArquivoAcessos(dados.rede, 'xlsx');
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
