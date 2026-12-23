import { describe, expect, it } from 'vitest';
import { adminAtendeRegra, primeiraPaginaAdmin, filtrarNavegacao, itensDoMenuAdmin } from './adminNavegacao';

// Perfis reais (26/11/2026) de admins N1 sem 'dashboard': o login manda para
// /admin/dashboard, então a guarda precisa levá-los à 1ª página permitida.
const n1 = (permissoes) => ({ tipo: 'admin', nivel_admin: 1, permissoes });

describe('guardas de rota do admin (mesma regra do menu)', () => {
  it('N1 só com Conciliação de Caixas vai direto para ela', () => {
    const u = n1(['conciliacao_caixas']);
    expect(adminAtendeRegra(u, { permissao: 'dashboard' })).toBe(false);
    expect(primeiraPaginaAdmin(u)).toBe('/admin/bpo/conciliacao-caixas'); // não Contratos (aberto a todos)
    expect(adminAtendeRegra(u, { permissao: 'conciliacao_caixas' })).toBe(true);
    expect(adminAtendeRegra(u, { permissao: 'acessos' })).toBe(false);
  });

  it('N1 com Caixa administrativo e Acessos: 1ª página segue a ordem do menu', () => {
    // Caixa Administrativo fica no BPO, logo depois de Conciliação de Caixas.
    expect(primeiraPaginaAdmin(n1(['caixa_administrativo', 'acessos', 'conciliacao_caixas']))).toBe('/admin/bpo/conciliacao-caixas');
    expect(primeiraPaginaAdmin(n1(['caixa_administrativo', 'acessos']))).toBe('/admin/bpo/caixa-administrativo');
  });

  it('Cadastros abre com qualquer uma das abas', () => {
    const regra = { permissaoQualquer: ['clientes', 'colaboradores', 'usuarios', 'fornecedores', 'plano_contas', 'motivos'] };
    expect(adminAtendeRegra(n1(['motivos']), regra)).toBe(true);
    expect(adminAtendeRegra(n1(['acessos']), regra)).toBe(false);
  });

  it('Contratos, Pendências e Portal demo exigem a permissão de cada um', () => {
    const nomes = (perms) => itensDoMenuAdmin(filtrarNavegacao(n1(perms))).map(i => i.name);
    expect(nomes([])).toEqual([]);
    expect(primeiraPaginaAdmin(n1([]))).toBeNull();
    expect(nomes(['contratos', 'pendencias', 'portal_demo'])).toEqual(['Contratos', 'Cobrança do BPO', 'Pendências', 'Portal cliente · Demo']);
  });

  it('nível mínimo: Exportação contábil só N3', () => {
    const regra = { nivelMinimo: 3 };
    expect(adminAtendeRegra(n1(['dashboard']), regra)).toBe(false);
    expect(adminAtendeRegra({ tipo: 'admin', nivel_admin: 3, permissoes: [] }, regra)).toBe(true);
  });

  it('grupos: some sem filhos permitidos, vira item simples com 1, abre submenu com 2+', () => {
    const grupo = (u, nome) => filtrarNavegacao(u).flatMap(s => s.items).find(i => i.name === nome);
    // nenhum filho permitido → o grupo "Caixas" não aparece
    expect(grupo(n1(['acessos']), 'Caixas')).toBeUndefined();
    // 1 filho → aparece direto, sem grupo
    const so = filtrarNavegacao(n1(['conciliacao_caixas'])).flatMap(s => s.items);
    expect(so.map(i => i.name)).toEqual(['Conciliação de Caixas']);
    expect(so[0].children).toBeUndefined();
    // 2 filhos → grupo com submenu
    const g = grupo(n1(['conciliacao_caixas', 'caixa_administrativo']), 'Caixas');
    expect(g.children.map(c => c.href)).toEqual(['/admin/bpo/conciliacao-caixas', '/admin/bpo/caixa-administrativo']);
  });

  it('1ª página acha o item dentro de um grupo', () => {
    expect(primeiraPaginaAdmin(n1(['bpo_contas_receber', 'outras_contas']))).toBe('/admin/bpo/contas-receber');
  });
});
