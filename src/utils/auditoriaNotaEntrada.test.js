import { describe, it, expect } from 'vitest';
import { camposDoTexto, usuariosDasNotasEntrada, titulosDaAuditoria } from '../../supabase/functions/_shared/auditoriaNotaEntrada.js';

const CHAVE = '32261205552292000199550010006073001866426023';
const texto = (chave, usuario = 'MARCOS ALICIO') => [
  'Escrituração Automática: Não', 'Fornecedor: ATLANTICA', 'Tipo Inclusão: Importação de XML',
  `Usuário Inclusão: ${usuario}`, `Chave NFe Cte: ${chave}`, 'Número Nota: 000607300', 'Entrada: 03/12/2026',
  'Data Hora da Inclusão: 03/12/2026 09:56:37', 'Total: 17953.08',
].join('\r\n');
const evento = (quando, itens, usuarioNome = 'MARCOS ALICIO', auditoriaCodigo = 'ev' + quando) => ({ auditoriaCodigo, dataHoraEvento: quando, usuarioCodigo: 68219, usuarioNome, itens });

describe('camposDoTexto', () => {
  it('separa pelo primeiro ":" e ignora linhas sem campo', () => {
    expect(camposDoTexto('A: 1\nData Hora da Inclusão: 03/12/2026 09:56:37\nsolto\n')).toEqual({ A: '1', 'Data Hora da Inclusão': '03/12/2026 09:56:37' });
  });
});

describe('usuariosDasNotasEntrada', () => {
  it('pega chave, usuário e data de entrada da inclusão da nota', () => {
    const m = usuariosDasNotasEntrada([evento('2026-12-03T09:56:37-03:00', [
      { tabela: 'Nota Entrada', operacao: 'INCLUIR', textoAuditado: texto(CHAVE) },
      { tabela: 'Título Pagar', operacao: 'INCLUIR', textoAuditado: 'Nota de Entrada: POSTO, 000607300, 1' },
    ])]);
    expect(m.size).toBe(1);
    expect(m.get(CHAVE)).toEqual({ usuario: 'MARCOS ALICIO', usuario_codigo: 68219, incluida_em: '2026-12-03T09:56:37-03:00', data_entrada: '2026-12-03' });
  });
  it('ignora alteração, manifestação e nota sem chave de 44 dígitos', () => {
    const m = usuariosDasNotasEntrada([evento('2026-12-03T10:00:00-03:00', [
      { tabela: 'Nota Entrada', operacao: 'ALTERAR', textoAuditado: texto(CHAVE) },
      { tabela: 'Nota Manifestação', operacao: 'INCLUIR', textoAuditado: `Chave: ${CHAVE}` },
      { tabela: 'Nota Entrada', operacao: 'INCLUIR', textoAuditado: texto('123') },
    ])]);
    expect(m.size).toBe(0);
  });
  it('nota relançada: vale a última inclusão; sem "Usuário Inclusão", usa o usuário do evento', () => {
    const m = usuariosDasNotasEntrada([
      evento('2026-12-05T08:00:00-03:00', [{ tabela: 'Nota Entrada', operacao: 'INCLUIR', textoAuditado: texto(CHAVE, 'CIMARA') }], 'CIMARA'),
      evento('2026-12-03T09:56:37-03:00', [{ tabela: 'Nota Entrada', operacao: 'INCLUIR', textoAuditado: texto(CHAVE) }]),
      evento('2026-12-06T08:00:00-03:00', [{ tabela: 'nota entrada', operacao: 'incluir', textoAuditado: `Chave NFe Cte: ${'9'.repeat(44)}` }], 'LAIS'),
    ]);
    expect(m.get(CHAVE).usuario).toBe('CIMARA');
    expect(m.get('9'.repeat(44)).usuario).toBe('LAIS');
  });
});

describe('titulosDaAuditoria', () => {
  const tit = (ref, extra = []) => [
    'Titulo Adiantado: Não', 'Centro de Custo: POSTO', 'Fornecedor: EDP ESPIRITO SANTO', ...extra, 'Parcela: 1',
    'Plano de Conta: 2.04.01, ENERGIA ELETRICA', 'Quantidade de parcelas totais: 1', `Referência: ${ref}`, 'Tipo do Lançamento: Boleto',
    'Número do Título: 123456/001', 'Descrição: CONTA DE LUZ 12/2026', 'Data de Movimento: 16/12/2026', 'Data de Vencimento: 29/12/2026',
    'Pago: Não', 'Tipo: T', 'Valor: 1.234,56',
  ].join('\r\n');
  it('lê o título, marca o que veio da nota de entrada e a exclusão', () => {
    const { incluidos, exclusoes } = titulosDaAuditoria([
      evento('2026-12-16T10:00:00-03:00', [
        { tabela: 'Título Pagar', operacao: 'INCLUIR', textoAuditado: tit('9050') },
        { tabela: 'Título Pagar', operacao: 'INCLUIR', textoAuditado: tit('9051', ['Nota de Entrada: POSTO CAPIXABA, 000001878, 1']) },
        { tabela: 'Título Pagar Pago', operacao: 'INCLUIR', textoAuditado: 'Referência: 007524' },
      ], 'CCI BPO - CAPIXABA'),
      evento('2026-12-17T09:00:00-03:00', [{ tabela: 'Título Pagar', operacao: 'EXCLUIR', textoAuditado: tit('9050') }], 'CCI BPO - CAPIXABA'),
    ]);
    expect(incluidos.size).toBe(2);
    expect(incluidos.get('9050')).toMatchObject({
      numero: '123456/001', parcela: '1', fornecedor: 'EDP ESPIRITO SANTO', plano_conta: '2.04.01, ENERGIA ELETRICA', descricao: 'CONTA DE LUZ 12/2026',
      valor: 1234.56, data_movimento: '2026-12-16', vencimento: '2026-12-29', lancado_por: 'CCI BPO - CAPIXABA', com_nota: false,
    });
    expect(incluidos.get('9051').com_nota).toBe(true);
    expect(exclusoes).toEqual([expect.objectContaining({ referencia: '9050', numero: '123456/001', valor: 1234.56, quando: '2026-12-17T09:00:00-03:00' })]);
  });
  it('título criado no contas a pagar (sem "Referência"): chave = item da auditoria; exclusão sem referência', () => {
    const semRef = (n) => ['Fornecedor: SINDIPOSTOS', 'Parcela: 1', 'Quantidade de parcelas totais: 1', `Número do Título: F - ${n}`, 'Data de Movimento: 30/11/2026', 'Valor: 378,30'].join('\n');
    const { incluidos, exclusoes } = titulosDaAuditoria([
      evento('2026-12-08T10:00:00-03:00', [
        { tabela: 'Título Pagar', operacao: 'INCLUIR', sequencia: 1, textoAuditado: semRef('054/2026') },
        { tabela: 'Título Pagar', operacao: 'INCLUIR', sequencia: 2, textoAuditado: semRef('055/2026') },
      ], 'CCI BPO - CAPIXABA', 'abc'),
      evento('2026-12-09T10:00:00-03:00', [{ tabela: 'Título Pagar', operacao: 'EXCLUIR', textoAuditado: semRef('055/2026') }], 'CCI BPO - CAPIXABA', 'def'),
    ]);
    expect([...incluidos.keys()]).toEqual(['A:abc:1', 'A:abc:2']);
    expect(incluidos.get('A:abc:1')).toMatchObject({ numero: 'F - 054/2026', valor: 378.3, com_nota: false, lancado_por: 'CCI BPO - CAPIXABA' });
    expect(exclusoes[0]).toMatchObject({ referencia: null, numero: 'F - 055/2026', parcela: '1', fornecedor: 'SINDIPOSTOS', valor: 378.3 });
  });
});
