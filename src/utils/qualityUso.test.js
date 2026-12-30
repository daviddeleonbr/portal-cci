import { describe, expect, it } from 'vitest';
import { rotuloPeriodo } from './qualityGraos';
import { criarAcumulador, ipRecusado } from '../../supabase/functions/_shared/qualityUso.js';

describe('uso da API Quality', () => {
  it('tira o IP da recusa da Quality', () => {
    expect(ipRecusado('O IP 18.228.1.2 não está autorizado a usar esta chave de integração.')).toBe('18.228.1.2');
    expect(ipRecusado('Chave informada é inválida.')).toBe('');
    expect(ipRecusado(null)).toBe('');
  });

  it('soma por rede, caminho e IP, separando recusa de outros erros', () => {
    const a = criarAcumulador();
    const base = { chave_api_id: 'r1', caminho: 'direto' };
    a.somar({ ...base, status: 200 });
    a.somar({ ...base, status: 500, erro: 'HTTP 500: <html><b>falhou</b></html>' });
    a.somar({ ...base, status: 0, erro: 'Falha de conexão' });
    a.somar({ ...base, ip: '1.2.3.4', fonte: 'recusado', status: 403 });
    const [lote] = a.drenar();
    expect(lote).toHaveLength(2);
    expect(lote[0]).toMatchObject({ consultas: 3, recusadas: 0, erros: 2, ultimo_erro: 'Falha de conexão' });
    expect(lote[1]).toMatchObject({ consultas: 1, recusadas: 1, erros: 0, ip: '1.2.3.4' });
    expect(a.vazio).toBe(true);
  });

  it('amostra de IP não conta como consulta e sem rede não registra', () => {
    const a = criarAcumulador();
    a.somar({ chave_api_id: 'r1', caminho: 'direto', ip: '1.2.3.4', fonte: 'amostra' });
    a.somar({ caminho: 'direto', status: 200 });
    expect(a.drenar()).toEqual([[expect.objectContaining({ consultas: 0, fonte: 'amostra' })]]);
  });

  it('separa por minuto e informa há quanto tempo foi', () => {
    let t = 60_000 * 100;
    const a = criarAcumulador({ agora: () => t });
    a.somar({ chave_api_id: 'r1', caminho: 'direto', status: 200 });
    t += 50_000; a.somar({ chave_api_id: 'r1', caminho: 'direto', status: 200 });
    t += 20_000; a.somar({ chave_api_id: 'r1', caminho: 'direto', status: 200 });
    t += 5_000;
    expect(a.drenar()[0].map((l) => [l.consultas, l.atras])).toEqual([[2, 75], [1, 5]]);
  });

  it('rotula os períodos do gráfico', () => {
    expect(rotuloPeriodo('2026-12-30T19:05:00', 'minuto')).toBe('19:05');
    expect(rotuloPeriodo('2026-12-30T19:00:00', 'hora', true)).toBe('30/12 às 19:00');
    expect(rotuloPeriodo('2026-12-28T00:00:00', 'semana', true)).toBe('Semana de 28/12/2026');
    expect(rotuloPeriodo('2026-12-01T00:00:00', 'mes')).toBe('dez/26');
  });

  it('divide em lotes de 200', () => {
    const a = criarAcumulador();
    for (let i = 0; i < 450; i++) a.somar({ chave_api_id: 'r1', caminho: 'direto', ip: `10.0.${i >> 8}.${i & 255}`, status: 200 });
    expect(a.drenar().map((l) => l.length)).toEqual([200, 200, 50]);
  });
});
