import { describe, expect, it } from 'vitest';
import { chaveNfeValida } from './nfe';

// DV calculado à parte: exemplo do Manual de Orientação do Contribuinte (NF-e).
const CHAVE = '52060433009911002506550120000007800267301615';

describe('chaveNfeValida', () => {
  it('aceita a chave certa, com ou sem espaços', () => {
    expect(chaveNfeValida(CHAVE)).toBe(true);
    expect(chaveNfeValida(CHAVE.replace(/(\d{4})/g, '$1 '))).toBe(true);
  });
  it('recusa número trocado, tamanho errado e vazio', () => {
    expect(chaveNfeValida(CHAVE.replace('7800', '7801'))).toBe(false);
    expect(chaveNfeValida(CHAVE.slice(0, 43))).toBe(false);
    expect(chaveNfeValida('')).toBe(false);
    expect(chaveNfeValida(null)).toBe(false);
  });
});
