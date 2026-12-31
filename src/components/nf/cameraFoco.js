// Escolha da lente e foco da câmera do leitor (LeitorCamera).
//
// Em celular com várias câmeras traseiras (ex.: Galaxy S24) o navegador pode
// entregar a ultra-angular, que em vários modelos tem foco FIXO: o código de
// barras de perto nunca fica nítido. Aqui a gente abre, confere se a lente foca
// sozinha e, se não, procura outra traseira que foque.

const CHAVE_LENTE = 'cci_leitor_camera';
const ANDROID = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });

export const focaSozinha = (caps) => !!caps?.focusMode?.includes?.('continuous');

// Só as câmeras traseiras, pelo nome ("camera2 0, facing back").
export function camerasTraseiras(dispositivos) {
  const videos = (dispositivos || []).filter((d) => d.kind === 'videoinput' && d.deviceId);
  const tras = videos.filter((d) => /back|rear|environment|traseira/i.test(d.label));
  return tras.length ? tras : videos.filter((d) => d.label && !/front|user|frontal/i.test(d.label));
}

export const temZoom2x = (caps) => !!caps?.zoom && caps.zoom.min <= 1 && caps.zoom.max >= 2;

// applyConstraints SUBSTITUI o ajuste anterior: mandar só a lanterna derruba o
// foco contínuo. Por isso foco, lanterna e zoom vão sempre juntos, num conjunto
// só com o que a câmera suporta (um item sem suporte invalida o conjunto).
export function montarAjuste(caps, { lanterna = false, zoom = 1, foco = 'continuous' } = {}) {
  const a = {};
  if (caps?.focusMode?.includes?.(foco)) {
    a.focusMode = foco;
    if (foco === 'single-shot') a.pointsOfInterest = [{ x: 0.5, y: 0.5 }];
  }
  if (caps?.torch) a.torch = lanterna;
  if (temZoom2x(caps)) a.zoom = zoom;
  return a;
}

// Último ajuste pedido em cada câmera (lanterna e zoom), para o refoco não
// devolver um estado antigo se a pessoa mexeu em algo ou fechou o leitor.
const ultimoAjuste = new WeakMap();

export async function ajustarCamera(trilha, opcoes = {}) {
  ultimoAjuste.set(trilha, opcoes);
  const a = montarAjuste(trilha.getCapabilities?.(), opcoes);
  if (Object.keys(a).length) await trilha.applyConstraints({ advanced: [a] });
}

// Foca uma vez no centro (onde está a moldura) e volta ao foco contínuo.
export async function refocar(trilha) {
  try {
    const a = montarAjuste(trilha.getCapabilities?.(), { ...ultimoAjuste.get(trilha), foco: 'single-shot' });
    if (a.focusMode) await trilha.applyConstraints({ advanced: [a] });
    await esperar(1200);
  } catch { /* sem foco por toque */ }
  if (trilha.readyState === 'live') await ajustarCamera(trilha, ultimoAjuste.get(trilha)).catch(() => {});
}

// O Chrome preenche foco/lanterna/zoom um pouco depois de abrir a câmera.
async function esperarFoco(trilha) {
  for (let i = 0; i < 8; i += 1) {
    if (focaSozinha(trilha.getCapabilities?.())) return true;
    await esperar(100);
  }
  return false;
}

let lenteDaSessao = null;
function lenteLembrada() {
  try { return lenteDaSessao || localStorage.getItem(CHAVE_LENTE); } catch { return lenteDaSessao; }
}
function lembrarLente(id) {
  lenteDaSessao = id;
  try {
    if (id) localStorage.setItem(CHAVE_LENTE, id);
    else localStorage.removeItem(CHAVE_LENTE);
  } catch { /* sem armazenamento */ }
}

const TAMANHO = { width: { ideal: 1920 }, height: { ideal: 1080 } };
const abrirLente = (id) => navigator.mediaDevices.getUserMedia({
  audio: false,
  video: { ...(id ? { deviceId: { exact: id } } : { facingMode: { ideal: 'environment' } }), ...TAMANHO },
});
const idDaLente = (stream) => stream.getVideoTracks()[0]?.getSettings?.().deviceId;
const fechar = (stream) => stream.getTracks().forEach((t) => t.stop());

export async function listarTraseiras() {
  try { return camerasTraseiras(await navigator.mediaDevices.enumerateDevices()); } catch { return []; }
}

// lenteEscolhida: a pessoa tocou em "trocar câmera"; vale e fica lembrada.
export async function abrirCameraComFoco(lenteEscolhida) {
  const preferida = lenteEscolhida || lenteLembrada();
  if (preferida) {
    try {
      const s = await abrirLente(preferida);
      if (lenteEscolhida) lembrarLente(lenteEscolhida);
      return s;
    } catch (e) {
      if (e?.name === 'NotAllowedError') throw e;
      lembrarLente(null);   // o id mudou ou a lente sumiu: escolhe de novo
    }
  }

  const primeira = await abrirLente();
  // Fora do Android o sistema já troca de lente sozinho; no Firefox não dá para saber.
  if (!ANDROID || !navigator.mediaDevices.getSupportedConstraints?.().focusMode) return primeira;
  const idPrimeira = idDaLente(primeira);
  if (await esperarFoco(primeira.getVideoTracks()[0])) return primeira;

  const outras = (await listarTraseiras()).filter((d) => d.deviceId !== idPrimeira);
  if (!outras.length) return primeira;
  fechar(primeira);   // o Android só abre uma câmera por vez
  for (const d of outras) {
    try {
      const s = await abrirLente(d.deviceId);
      if (await esperarFoco(s.getVideoTracks()[0])) { lembrarLente(d.deviceId); return s; }
      fechar(s);
    } catch { /* tenta a próxima */ }
  }
  lenteDaSessao = idPrimeira || null;   // nenhuma foca: não procura de novo nesta sessão
  return abrirLente(idPrimeira);
}
