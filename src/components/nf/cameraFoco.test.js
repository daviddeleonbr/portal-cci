import { describe, it, expect, vi } from 'vitest';
import { ajustarCamera, camerasTraseiras, focaSozinha, montarAjuste, refocar, temZoom2x } from './cameraFoco';

const cam = (deviceId, label, kind = 'videoinput') => ({ deviceId, label, kind });
const S24 = { focusMode: ['manual', 'single-shot', 'continuous'], torch: true, zoom: { min: 1, max: 8 } };

describe('camerasTraseiras', () => {
  it('fica só com as traseiras', () => {
    const r = camerasTraseiras([cam('a', 'camera2 1, facing front'), cam('b', 'camera2 2, facing back'), cam('c', 'camera2 0, facing back'), cam('m', 'Mic', 'audioinput')]);
    expect(r.map((d) => d.deviceId)).toEqual(['b', 'c']);
  });
  it('sem permissão (nomes vazios) não chuta', () => {
    expect(camerasTraseiras([cam('a', ''), cam('', '')])).toEqual([]);
  });
});

describe('montarAjuste', () => {
  it('ligar a lanterna mantém o foco contínuo e o zoom', () => {
    expect(montarAjuste(S24, { lanterna: true, zoom: 2 })).toEqual({ focusMode: 'continuous', torch: true, zoom: 2 });
  });
  it('foco por toque aponta para o centro', () => {
    expect(montarAjuste(S24, { foco: 'single-shot' })).toMatchObject({ focusMode: 'single-shot', pointsOfInterest: [{ x: 0.5, y: 0.5 }] });
  });
  it('só pede o que a câmera suporta', () => {
    expect(montarAjuste({ focusMode: ['manual'] }, { lanterna: true, zoom: 2 })).toEqual({});
    expect(montarAjuste(undefined)).toEqual({});
  });
});

it('reconhece lente de foco fixo e zoom', () => {
  expect(focaSozinha(S24)).toBe(true);
  expect(focaSozinha({ focusMode: ['manual'] })).toBe(false);
  expect(focaSozinha({})).toBe(false);
  expect(temZoom2x(S24)).toBe(true);
  expect(temZoom2x({ zoom: { min: 1, max: 1 } })).toBe(false);
});

it('fechar o leitor durante o refoco não reacende a lanterna', async () => {
  vi.useFakeTimers();
  try {
    const pedidos = [];
    const trilha = { readyState: 'live', getCapabilities: () => S24, applyConstraints: async (c) => { pedidos.push(c.advanced[0]); } };
    await ajustarCamera(trilha, { lanterna: true, zoom: 2 });
    const foco = refocar(trilha);
    await ajustarCamera(trilha);   // leitor fechou: lanterna apagada
    await vi.runAllTimersAsync();
    await foco;
    expect(pedidos.at(-1)).toEqual({ focusMode: 'continuous', torch: false, zoom: 1 });
  } finally { vi.useRealTimers(); }
});
