import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { agruparPorEmpresa, montarExcelAcessos, montarPdfAcessos, nomeArquivoAcessos, urlCurta, urlSegura } from './acessosExportacao';
import { escXml, letraColuna, serialExcel } from './planilhaXlsx';

const clientes = [
  { id: 'b', razao_social: 'POSTO B LTDA', cnpj: '11222333000181' },
  { id: 'a2', razao_social: 'AUTO POSTO 10', cnpj: '22' }, { id: 'a1', razao_social: 'AUTO POSTO 2', cnpj: '33' },
];
const ac = (id, cliente_id, plataforma, extra = {}) => ({ id, cliente_id, plataforma, categoria: 'adquirente', login: `l${id}`, senha: `s${id}`, updated_at: '2026-12-31T15:07:00Z', ...extra });
const acessos = [
  ac(1, 'b', 'Stone'), ac(2, 'b', 'Cielo', { login: '07243670717', senha: '=1+1' }), ac(3, null, 'CSONLINE', { url: 'exemplo.com/login', observacao: 'linha 1\nlinha 2' }),
  ac(4, 'a2', 'Rede'), ac(5, 'a1', 'Rede', { senha: ' a<b>&"_x0041_ ' }), ac(6, 'fora', 'Getnet', { cliente: { razao_social: 'ZZ INATIVA' } }),
];

describe('agruparPorEmpresa', () => {
  const g = agruparPorEmpresa(acessos, clientes);
  it('rede toda primeiro, empresas em ordem natural e nada se perde', () => {
    expect(g.map(x => x.nome)).toEqual(['Toda a rede', 'AUTO POSTO 2', 'AUTO POSTO 10', 'POSTO B LTDA', 'ZZ INATIVA']);
    expect(g.reduce((s, x) => s + x.acessos.length, 0)).toBe(acessos.length);
  });
  it('plataformas em ordem dentro da empresa, com CNPJ formatado', () => {
    expect(g[3].acessos.map(a => a.plataforma)).toEqual(['Cielo', 'Stone']);
    expect(g[3].cnpj).toBe('11.222.333/0001-81');
  });
});

describe('links e nomes', () => {
  it('link só para endereço http(s) válido', () => {
    expect(urlSegura('exemplo.com/a b')).toBe('https://exemplo.com/a%20b');
    expect(urlSegura('javascript:alert(1)')).toBe(null);
    expect(urlSegura('')).toBe(null);
    expect(urlCurta('https://exemplo.com/')).toBe('exemplo.com');
    expect(urlCurta('x'.repeat(80))).toHaveLength(60);
  });
  it('nome do arquivo', () => expect(nomeArquivoAcessos('Rede São João', 'pdf', new Date(2026, 11, 31))).toBe('acessos-rede-sao-joao-2026-12-31.pdf'));
  it('auxiliares da planilha', () => {
    expect([0, 25, 26, 51, 52].map(letraColuna)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA']);
    expect(serialExcel(new Date(2026, 0, 1, 12))).toBeCloseTo(46023.5, 6);
    expect(escXml('_x0041_\u0001')).toBe('_x005F_x0041_');
  });
});

describe('Excel', () => {
  it('traz todos os valores exatamente como cadastrados, como texto', async () => {
    const wb = XLSX.read(await montarExcelAcessos({ acessos, clientes, rede: 'Rede X' }), { type: 'array' });
    expect(wb.SheetNames).toEqual(['Por empresa', 'Lista']);
    const lista = XLSX.utils.sheet_to_json(wb.Sheets.Lista);
    expect(lista).toHaveLength(acessos.length);
    const cielo = lista.find(l => l.Plataforma === 'Cielo');
    expect(cielo).toMatchObject({ Empresa: 'POSTO B LTDA', Login: '07243670717', Senha: '=1+1' });
    expect(Object.values(wb.Sheets.Lista).some(c => c?.f)).toBe(false); // senha com "=" não vira fórmula
    expect(lista.find(l => l.Empresa === 'AUTO POSTO 2').Senha).toBe(' a<b>&"_x0041_ ');
    const visual = XLSX.utils.sheet_to_json(wb.Sheets['Por empresa'], { header: 1 }).flat();
    acessos.forEach(a => { expect(visual).toContain(a.login); expect(visual).toContain(a.senha); });
  });
});

describe('PDF', () => {
  it('sai em paisagem e quebra em páginas', async () => {
    const muitos = Array.from({ length: 60 }, (_, i) => ac(i, ['a1', 'a2', 'b'][i % 3], `Plataforma ${i}`));
    const doc = await montarPdfAcessos({ acessos: muitos, clientes, rede: 'Rede X' }, { libs: [{ default: jsPDF }, { default: autoTable }], recursos: {} });
    expect(doc.internal.pageSize.getWidth()).toBeGreaterThan(doc.internal.pageSize.getHeight());
    expect(doc.getNumberOfPages()).toBeGreaterThan(2);
  });
});
