import { describe, expect, it } from 'vitest';
import { detalharSangrias, agruparConciliacoesPorDeposito, agruparEntradasPorTurno, agruparLinhasPorTurno, filtrarNaoConciliados } from './caixaAdministrativo';

// Dados reais (resumidos) da Dona Rosa II em 23/11/2026: 2º turno, caixa 3169593,
// transferência de 4.740,00 para o CAIXA ESCRITORIO (conta 81879) = 3 sangrias.
const mov = (extra) => ({
  empresaCodigo: 11410, movimentoContaCodigo: 37630280, valor: 4740, dataMovimento: '2026-11-23',
  descricao: 'TRANSF. SANGRIA EM DINHEIRO CAIXA 23/11/2026 2º TURNO 001 -> CAIXA ESCRITORIO',
  tipoDocumentoOrigem: 'TRANSFERENCIA_SANGRIA', documentoOrigemCodigo: 3169593,
  tipo: 'Crédito', contaCodigo: 81879, saldo: 100, _ordem: 5, ...extra,
});
const sg = (codigo, dinheiro, hora, extra) => ({
  sangriaCodigo: codigo, empresaCodigo: 11410, caixaCodigo: 3169593, contaCodigo: 81879,
  funcionarioCodigo: 201638, dinheiro, dataSangria: '2026-11-23', horaSangria: hora, coo: '00000341', ...extra,
});
const sangrias = [sg(6211937, 1740, '14:17:35'), sg(6209940, 2000, '10:00:09'), sg(6210489, 1000, '11:39:05')];
const nomes = new Map([['201638', 'MARIA']]);

describe('caixa administrativo — sangria por sangria', () => {
  it('troca o total do turno pelas sangrias, em ordem de hora', () => {
    const r = detalharSangrias([mov()], sangrias, nomes);
    expect(r.map(x => x.valor)).toEqual([2000, 1000, 1740]);
    expect(r.map(x => x._sangria.hora)).toEqual(['10:00', '11:39', '14:17']);
    expect(r[0]._sangria).toMatchObject({ funcionarioNome: 'MARIA', coo: '341', indice: 1, total: 3 });
    // saldo da API só na última (é o saldo depois da transferência inteira)
    expect(r.map(x => !!x._semSaldoApi)).toEqual([true, true, false]);
    expect(r.every(x => x._ordem > 5 && x._ordem < 6)).toBe(true);
  });

  it('não mexe em movimentos que não são transferência de sangria', () => {
    const outro = { ...mov(), tipoDocumentoOrigem: 'TRANSFERENCIA', valor: 46886 };
    expect(detalharSangrias([outro], sangrias, nomes)).toEqual([outro]);
  });

  it('soma que não bate mantém o total e sinaliza', () => {
    const r = detalharSangrias([mov({ valor: 4800 })], sangrias, nomes);
    expect(r).toHaveLength(1);
    expect(r[0].valor).toBe(4800);
    expect(r[0]._sangriasNaoConferem).toEqual({ soma: 4740, qtd: 3 });
  });

  it('lado de origem (débito no caixa do PDV) usa todas as sangrias do caixa', () => {
    const debito = mov({ tipo: 'Débito', contaCodigo: 9868 });
    expect(detalharSangrias([debito], sangrias, nomes).map(x => x.valor)).toEqual([2000, 1000, 1740]);
  });

  it('caixa com duas transferências para a mesma conta reparte as sangrias (26/11, 2º turno)', () => {
    const cx = { documentoOrigemCodigo: 3173905 };
    const movs = [mov({ ...cx, movimentoContaCodigo: 1, valor: 470, _ordem: 1 }), mov({ ...cx, movimentoContaCodigo: 2, valor: 3235, _ordem: 2 })];
    const s = (c, v, h) => sg(c, v, h, { caixaCodigo: 3173905 });
    const r = detalharSangrias(movs, [s(6233190, 200, '11:25'), s(6233191, 1700, '11:24'), s(6234308, 1335, '14:05'), s(6240053, 470, '08:53')], nomes);
    expect(r.filter(x => x.movimentoContaCodigo === 1).map(x => x.valor)).toEqual([470]);
    expect(r.filter(x => x.movimentoContaCodigo === 2).map(x => x.valor)).toEqual([1700, 200, 1335]);
    expect(r.some(x => x._sangriasNaoConferem)).toBe(false);
  });

  it('COO "Não Inf." não aparece', () => {
    const r = detalharSangrias([mov({ valor: 2000 })], [sg(9, 2000, '08:53', { coo: 'Não Inf.' })], nomes);
    expect(r[0]._sangria.coo).toBe('');
  });

  it('ignora sangria sem dinheiro e separa por empresa', () => {
    const extras = [sg(1, 0, '09:00', { cheque: 50 }), sg(2, 4740, '09:00', { empresaCodigo: 999 })];
    expect(detalharSangrias([mov()], [...sangrias, ...extras], nomes)).toHaveLength(3);
  });
});

describe('caixa administrativo — relatório de conciliações por depósito', () => {
  const it_ = (item_chave, lado, data, valor) => ({ item_chave, lado, data, valor, descricao: item_chave });
  const conc = (id, itens) => ({ id, empresa_codigo: 1, conta_codigo: 9, itens });

  it('agrupa as entradas no dia do depósito, com totais e diferença', () => {
    const lista = [
      conc('a', [it_('m:10:s:1', 'entrada', '2026-12-01', 700), it_('m:10:s:2', 'entrada', '2026-12-02', 300.5), it_('m:50', 'saida', '2026-12-03', 1000)]),
      conc('b', [it_('m:11', 'entrada', '2026-12-03', 200), it_('m:60', 'saida', '2026-12-03', 200)]),
      conc('c', [it_('m:12', 'entrada', '2026-11-30', 90), it_('m:70', 'saida', '2026-12-01', 90)]),
    ];
    const dias = agruparConciliacoesPorDeposito(lista, { de: '2026-12-01', ate: '2026-12-07' });
    expect(dias.map(d => d.data)).toEqual(['2026-12-01', '2026-12-03']);
    const d3 = dias[1];
    expect(d3.grupos.map(g => g.id)).toEqual(['a', 'b']);
    expect(d3.grupos[0].entradas).toHaveLength(2);
    expect(d3.grupos[0].totalEntradas).toBe(1000.5);
    expect(d3.grupos[0].diferenca).toBe(0.5);
    expect(d3.totalSaidas).toBe(1200);
    // entrada de antes do período aparece no grupo do depósito
    expect(dias[0].grupos[0].entradas[0].data).toBe('2026-11-30');
  });

  it('usa a data da última saída e ignora depósito fora do período', () => {
    const lista = [
      conc('x', [it_('m:1', 'entrada', '2026-12-01', 100), it_('m:2', 'saida', '2026-12-02', 50), it_('m:3', 'saida', '2026-12-09', 50)]),
      conc('y', [it_('m:4', 'entrada', '2026-12-02', 10), it_('m:5', 'saida', '2026-12-04', 10)]),
    ];
    const dias = agruparConciliacoesPorDeposito(lista, { de: '2026-12-01', ate: '2026-12-07' });
    expect(dias.map(d => d.data)).toEqual(['2026-12-04']);
  });
});

describe('agruparEntradasPorTurno', () => {
  it('junta as sangrias da mesma transferência e mantém o resto separado', () => {
    const en = (item_chave, data, valor, descricao) => ({ item_chave, lado: 'entrada', data, valor, descricao });
    const g = agruparEntradasPorTurno([
      en('m:10:s:1', '2026-11-27', 1000, 'SANGRIA CAIXA 27/11/2026 2º TURNO 001 -> ADMIN · 16:54 · FULANO'),
      en('m:10:s:2', '2026-11-27', 700.1, 'SANGRIA CAIXA 27/11/2026 2º TURNO 001 -> ADMIN · 19:32 · FULANO'),
      en('m:11', '2026-11-27', 50, 'SUPRIMENTO'),
      en('m:12:s:9', '2026-11-28', 900, 'SANGRIA CAIXA 28/11/2026 1º TURNO 001 -> ADMIN · 10:04 · BELTRANA'),
      en('m:10:s:3', '2026-11-27', 0.2, 'SANGRIA CAIXA 27/11/2026 2º TURNO 001 -> ADMIN · 23:34 · FULANO'),
    ]);
    expect(g.map(x => x.chave)).toEqual(['m:10', 'i:m:11', 'm:12']);
    expect(g[0]).toMatchObject({ qtd: 3, valor: 1700.3, turno: true, descricao: 'SANGRIA CAIXA 27/11/2026 2º TURNO 001 -> ADMIN' });
    expect(g[1]).toMatchObject({ qtd: 1, turno: false, descricao: 'SUPRIMENTO' });
  });
});

describe('agruparLinhasPorTurno', () => {
  it('junta as sangrias consecutivas da mesma transferência numa linha do turno', () => {
    const sg = (id, mov, valor, saldo) => ({ id, movimentoContaCodigo: mov, tipo: 'credito', valor, saldo, sangria: { codigo: id }, chaveItem: `m:${mov}:s:${id}` });
    const linhas = agruparLinhasPorTurno([
      sg(1, 10, 1000, 1000), sg(2, 10, 700.1, 1700.1),
      { id: 'x', movimentoContaCodigo: 11, tipo: 'debito', valor: 50, saldo: 1650.1, sangria: null, chaveItem: 'm:11' },
      sg(3, 12, 0.2, 1650.3),
    ]);
    expect(linhas.map(l => l.chaveItem)).toEqual(['m:10', 'm:11', 'm:12']);
    expect(linhas[0]).toMatchObject({ valor: 1700.1, saldo: 1700.1, sangria: null });
    expect(linhas[0].turno.sangrias).toHaveLength(2);
    expect(linhas[1].turno).toBeUndefined();
  });
});

describe('filtrarNaoConciliados', () => {
  const l = (chaveItem, tipo, valor, data, saldo) => ({ chaveItem, tipo, valor, data, saldo });
  const bloco = (dias) => ({ chave: 'x', dias, linhas: dias.flatMap(d => d.linhas), entradas: 999, saidas: 999 });
  const feitas = new Set(['a', 'b', 's1']);
  const conciliada = (x) => feitas.has(x.chaveItem);

  it('tira os conciliados e os dias vazios, e soma só o que falta, mantendo o saldo real', () => {
    const r = filtrarNaoConciliados(bloco([
      { data: '2026-12-07', linhas: [l('a', 'debito', 10, '2026-12-07', 0), l('b', 'credito', 5, '2026-12-07', 5)] },
      { data: '2026-12-08', linhas: [l('a', 'credito', 7, '2026-12-08', 12), l('c', 'credito', 0.1, '2026-12-08', 12.1), l('d', 'credito', 0.2, '2026-12-08', 12.3), l('e', 'debito', 3, '2026-12-08', 9.3)] },
    ]), conciliada);
    expect(r.dias.map(d => d.data)).toEqual(['2026-12-08']);
    expect(r.linhas.map(x => [x.chaveItem, x.saldo])).toEqual([['c', 12.1], ['d', 12.3], ['e', 9.3]]);
    expect([r.entradas, r.saidas, r.dias[0].entradas]).toEqual([0.3, 3, 0.3]);
  });

  it('turno conciliado em parte continua na lista e soma só as sangrias que faltam', () => {
    const turno = { ...l('t', 'credito', 100, '2026-12-08', 100), turno: { sangrias: [l('s1', 'credito', 60), l('s2', 'credito', 40)] } };
    const r = filtrarNaoConciliados(bloco([{ data: '2026-12-08', linhas: [turno] }]), conciliada);
    expect(r.linhas).toHaveLength(1);
    expect(r.entradas).toBe(40);
  });

  it('tudo conciliado: bloco vazio', () => {
    const r = filtrarNaoConciliados(bloco([{ data: '2026-12-07', linhas: [l('a', 'debito', 10, '2026-12-07', 0)] }]), conciliada);
    expect([r.dias, r.linhas, r.entradas, r.saidas]).toEqual([[], [], 0, 0]);
  });
});
