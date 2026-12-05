import { describe, expect, it } from 'vitest';
import { detalharSangrias } from './caixaAdministrativo';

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
