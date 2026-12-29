import { describe, it, expect } from 'vitest';
import { rotaPermitida, urlAsaas } from '../../supabase/functions/_shared/asaasRotas.js';

describe('rotaPermitida (asaas-proxy)', () => {
  it('libera o que a tela de Notas Fiscais usa', () => {
    for (const [m, c] of [
      ['GET', '/invoices'], ['POST', '/invoices'], ['GET', '/invoices/inv_000001'],
      ['POST', '/invoices/inv_000001/cancel'], ['POST', '/invoices/inv_000001/authorize'],
      ['GET', '/customers'], ['POST', '/customers'], ['GET', '/customers/cus_01'], ['PUT', '/customers/cus_01'],
    ]) expect(rotaPermitida(m, c), `${m} ${c}`).toEqual({ aceitaChaveDigitada: false });
  });
  it('chave digitada só para testar e consultar serviços', () => {
    expect(rotaPermitida('GET', '/finance/balance')).toEqual({ aceitaChaveDigitada: true });
    expect(rotaPermitida('GET', '/invoices/municipalServices')).toEqual({ aceitaChaveDigitada: true });
  });
  it('barra dinheiro, exclusão e caminho forjado', () => {
    for (const [m, c] of [
      ['POST', '/transfers'], ['POST', '/pix/transactions'], ['DELETE', '/customers/cus_01'], ['PUT', '/invoices/inv_1'],
      ['GET', '/customers/../transfers'], ['GET', '/invoices?x=1'], ['GET', '//evil.com'], ['GET', '@evil.com'], ['GET', '/invoices\n'],
      ['GET', undefined], [undefined, '/invoices'],
    ]) expect(rotaPermitida(m, c), `${m} ${c}`).toBeNull();
  });
});

describe('urlAsaas', () => {
  it('escolhe o ambiente e ignora filtro vazio', () => {
    expect(urlAsaas('producao', '/invoices', { limit: 100, offset: 0, status: '', customer: null })).toBe('https://api.asaas.com/v3/invoices?limit=100&offset=0');
    expect(urlAsaas('sandbox', '/finance/balance')).toBe('https://api-sandbox.asaas.com/v3/finance/balance');
  });
});
