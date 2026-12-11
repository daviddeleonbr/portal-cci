import { describe, expect, it } from 'vitest';
import { navegacaoDaSessao, itensDoMenu, itensBarraMobile } from './clienteNavegacao';

const sessao = (tipoCliente, permissoes, extra = {}) => ({
  tipoCliente,
  usuario: { permissoes },
  cliente: tipoCliente === 'webposto' ? { ...extra } : null,
  asRede: tipoCliente === 'autosystem' ? { ...extra } : null,
});
const BPO = ['tarefas', 'sangrias', 'fechamento_caixa', 'caixa_administrativo', 'notas_fiscais',
  'bpo_contas_pagar', 'bpo_contas_receber', 'outras_contas', 'acessos', 'lmc'];
const bpo = (s) => navegacaoDaSessao(s).find(x => x.section === 'BPO').items;

describe('menu do cliente: grupos do BPO', () => {
  it('webposto: Caixa, Contas BPO e Fiscal viram grupos', () => {
    const itens = bpo(sessao('webposto', BPO));
    expect(itens.map(i => i.name)).toEqual(['Minhas tarefas', 'Caixa', 'Contas BPO', 'Fiscal', 'Acessos']);
    expect(itens.find(i => i.name === 'Caixa').children.map(c => c.name))
      .toEqual(['Sangrias', 'Fechamento de caixa', 'Caixa Administrativo']);
    expect(itens.find(i => i.name === 'Fiscal').children.map(c => c.name)).toEqual(['Notas Fiscais', 'LMC']);
  });

  it('autosystem: Fiscal só com Notas Fiscais vira item simples', () => {
    const itens = bpo(sessao('autosystem', BPO));
    const notas = itens.find(i => i.name === 'Notas Fiscais');
    expect(notas.href).toBe('/cliente/autosystem/financeiro/notas-fiscais');
    expect(itens.some(i => i.name === 'Fiscal')).toBe(false);
    expect(itens.find(i => i.name === 'Contas BPO').children.map(c => c.name)).toEqual(['Contas a Pagar', 'Contas a Receber']);
  });

  it('a barra do celular continua achando os itens dentro dos grupos', () => {
    const nav = navegacaoDaSessao(sessao('webposto', BPO));
    expect(itensDoMenu(nav).map(i => i.href)).toContain('/cliente/webposto/sangrias');
    expect(itensBarraMobile(nav).map(i => i.name)).toEqual(['Minhas tarefas', 'Sangrias', 'Outras Contas', 'Notas Fiscais']);
  });
});
