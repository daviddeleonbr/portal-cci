// Leitor de código de barras pela câmera (Manifestação de Notas) — adaptado do
// NotaOK. Usa o leitor nativo do navegador quando ele lê EAN (Chrome Android);
// nos demais (iPhone, Android sem Google Play, Firefox) usa o ZXing em
// WebAssembly (pacote `barcode-detector`), com o .wasm servido pelo próprio app.
//
// Confirmação "segure firme": o mesmo código precisa ser lido algumas vezes em
// ~0,7 s antes de valer (evita leitura errada de passagem). A câmera fica aberta
// e pausada por 3 min depois que o leitor fecha, para o iPhone não pedir a
// permissão de novo a cada item. Lente, foco, lanterna e zoom: cameraFoco.js.

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Flashlight, SwitchCamera } from 'lucide-react';
import { eanValido } from './leitorCodigos';
import { abrirCameraComFoco, ajustarCamera, listarTraseiras, refocar, temZoom2x } from './cameraFoco';

const FORMATOS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];

let detectorPromessa = null;
function obterDetector() {
  detectorPromessa ??= (async () => {
    try {
      const nativos = (await window.BarcodeDetector?.getSupportedFormats?.()) || [];
      if (nativos.includes('ean_13')) {
        return new window.BarcodeDetector({ formats: FORMATOS.filter((f) => nativos.includes(f)) });
      }
    } catch { /* cai no ZXing */ }
    const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
      import('barcode-detector/ponyfill'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ]);
    prepareZXingModule({ overrides: { locateFile: (p, prefixo) => (p.endsWith('.wasm') ? wasmUrl : prefixo + p) }, fireImmediately: true });
    return new BarcodeDetector({ formats: FORMATOS });
  })();
  detectorPromessa.catch(() => { detectorPromessa = null; });
  return detectorPromessa;
}

const SEGURAR_MS = 3 * 60_000;
let camGuardada = null;   // { stream, timer }

function desligarGuardada() {
  if (!camGuardada) return;
  clearTimeout(camGuardada.timer);
  camGuardada.stream.getTracks().forEach((t) => t.stop());
  camGuardada = null;
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) desligarGuardada(); });
}

async function abrirCamera(lente) {
  const g = camGuardada;
  if (g && lente && g.stream.getVideoTracks()[0]?.getSettings?.().deviceId !== lente) {
    desligarGuardada();   // trocou de câmera: a guardada não serve
  } else if (g) {
    clearTimeout(g.timer);
    camGuardada = null;
    const vivas = g.stream.getVideoTracks().filter((t) => t.readyState === 'live');
    if (vivas.length) { vivas.forEach((t) => { t.enabled = true; }); return g.stream; }
    g.stream.getTracks().forEach((t) => t.stop());
  }
  return abrirCameraComFoco(lente);
}

function guardarCamera(stream) {
  if (!stream) return;
  if (document.hidden) { stream.getTracks().forEach((t) => t.stop()); return; }
  desligarGuardada();
  stream.getVideoTracks().forEach((t) => {
    ajustarCamera(t).catch(() => {});   // apaga a lanterna, sem perder o foco
    t.enabled = false;
  });
  camGuardada = { stream, timer: setTimeout(desligarGuardada, SEGURAR_MS) };
}

const IPHONE = typeof navigator !== 'undefined'
  && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

function mensagemErroCamera(e) {
  if (!window.isSecureContext) return 'A câmera só funciona em endereço seguro (https).';
  switch (e?.name) {
    case 'NotAllowedError': return IPHONE
      ? 'Permissão da câmera negada. No iPhone: Ajustes › Apps › Safari › Câmera › Permitir.'
      : 'Permissão da câmera negada. Libere a câmera para este site nas configurações do navegador.';
    case 'NotFoundError': case 'OverconstrainedError': return 'Nenhuma câmera encontrada neste aparelho.';
    case 'NotReadableError': return 'A câmera está sendo usada por outro aplicativo. Feche-o e tente de novo.';
    default: return 'Não foi possível abrir a câmera. Digite o código ou use o leitor USB.';
  }
}

const CONFIRMAR_MS = 700;
const MIN_LEITURAS = 3;
const PERDA_MS = 600;

// aceitar: filtra o que vale como leitura (padrão: EAN com dígito certo).
// largo: moldura comprida e baixa (código de barras do DANFE).
export default function LeitorCamera({ onLido, onErro, aceitar = eanValido, instrucao = 'Aponte para o código de barras', largo = false }) {
  const video = useRef(null);
  // Em ref: o pai recria as funções a cada render e isso não pode reiniciar a câmera.
  const cb = useRef({ onLido, onErro, aceitar });
  useEffect(() => { cb.current = { onLido, onErro, aceitar }; });
  const [fase, setFase] = useState('abrindo');
  const [alvo, setAlvo] = useState(null);
  const [lido, setLido] = useState('');
  const [trilha, setTrilha] = useState(null);
  const [recursos, setRecursos] = useState({});   // { torch, zoom2x } da lente aberta
  const [lanterna, setLanterna] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [lentes, setLentes] = useState([]);
  const [lente, setLente] = useState(null);        // escolhida no botão de trocar câmera

  useEffect(() => {
    let parar = false, stream, timer, fim, cand = null;
    const el = video.current;
    (async () => {
      try {
        const [det, s] = await Promise.all([obterDetector(), abrirCamera(lente)]);
        if (parar) return guardarCamera(s);
        stream = s;
        const t = stream.getVideoTracks()[0];
        const v = video.current;
        v.srcObject = stream;
        try { await v.play(); } catch { /* autoplay: o atributo cuida */ }
        if (parar) return;
        // Depois do play: antes disso o Chrome ainda não informa foco e lanterna.
        try { await ajustarCamera(t); } catch { /* sem suporte */ }
        const traseiras = await listarTraseiras();
        if (parar) return;
        const caps = t.getCapabilities?.();
        setTrilha(t);
        setRecursos({ torch: !!caps?.torch, zoom2x: temZoom2x(caps) });
        setLentes(traseiras.map((d) => d.deviceId));
        setFase('lendo');
        const ler = async () => {
          if (parar) return;
          if (v.readyState >= 2 && v.videoWidth) {
            let valor = null;
            try {
              const r = await det.detect(v);
              valor = r?.map((x) => x.rawValue?.trim()).find((x) => x && cb.current.aceitar(x)) || null;
            } catch { /* frame ruim */ }
            if (parar) return;
            const agora = performance.now();
            if (valor) {
              if (cand?.valor !== valor) cand = { valor, inicio: agora, n: 0 };
              cand.n += 1;
              cand.visto = agora;
              const progresso = Math.min(1, (agora - cand.inicio) / CONFIRMAR_MS);
              if (progresso >= 1 && cand.n >= MIN_LEITURAS) {
                parar = true;
                try { navigator.vibrate?.(80); } catch { /* sem vibração */ }
                setAlvo(null);
                setLido(valor);
                fim = setTimeout(() => cb.current.onLido(valor), 450);
                return;
              }
              setAlvo({ valor, progresso });
            } else if (cand && agora - cand.visto > PERDA_MS) {
              cand = null;
              setAlvo(null);
            }
          }
          timer = setTimeout(ler, 100);
        };
        ler();
      } catch (e) {
        if (!parar) cb.current.onErro?.(mensagemErroCamera(e));
      }
    })();
    return () => {
      parar = true; clearTimeout(timer); clearTimeout(fim);
      if (el) el.srcObject = null;
      guardarCamera(stream);
    };
  }, [lente]);

  const alternarLanterna = async () => {
    try { await ajustarCamera(trilha, { lanterna: !lanterna, zoom }); setLanterna(!lanterna); } catch { /* ignora */ }
  };
  const alternarZoom = async () => {
    const novo = zoom === 1 ? 2 : 1;
    try { await ajustarCamera(trilha, { lanterna, zoom: novo }); setZoom(novo); } catch { /* ignora */ }
  };
  const trocarCamera = () => {
    const atual = trilha?.getSettings?.().deviceId;
    const proxima = lentes[(lentes.indexOf(atual) + 1) % lentes.length];
    if (!proxima || proxima === lente) return;
    setFase('abrindo'); setTrilha(null); setRecursos({}); setLanterna(false); setZoom(1); setAlvo(null);
    setLente(proxima);
  };
  const focar = () => { if (trilha && fase === 'lendo' && !lido) refocar(trilha); };

  const verde = !!alvo || !!lido;
  const altura = `${Math.round((lido ? 1 : alvo?.progresso || 0) * 100)}%`;
  const texto = fase === 'abrindo' ? 'Abrindo a câmera…'
    : lido ? `Lido: ${lido}`
    : alvo ? 'Segure firme…'
    : instrucao;

  return (
    <div>
      <div onClick={focar} className="relative aspect-[4/3] sm:aspect-video rounded-xl overflow-hidden bg-black">
        <video ref={video} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className={`relative ${largo ? 'w-[92%] h-1/4' : 'w-4/5 h-1/3'} rounded-lg border-2 shadow-[0_0_0_9999px_rgba(0,0,0,.35)] flex items-center transition-colors duration-150
            ${verde ? 'border-emerald-400' : 'border-white/80'} ${lido ? 'bg-emerald-400/25' : ''}`}>
            {['-left-[5px]', '-right-[5px]'].map((lado) => (
              <span key={lado} className={`absolute ${lado} top-1/2 -translate-y-1/2 w-2 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,.9)] transition-[height] duration-100`}
                style={{ height: verde ? altura : 0 }} />
            ))}
            {fase === 'lendo' && !verde && <div className="w-full h-0.5 bg-blue-400/80 animate-pulse" />}
            {lido && <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-300 drop-shadow" />}
          </div>
        </div>
        <p className={`absolute bottom-2 inset-x-0 text-center text-[12.5px] pointer-events-none ${verde ? 'text-emerald-300 font-semibold' : 'text-white/90'}`}>
          {texto}
        </p>
        <div className="absolute top-2 right-2 flex gap-2" onClick={(e) => e.stopPropagation()}>
          {recursos.zoom2x && (
            <button type="button" onClick={alternarZoom} aria-label={zoom === 1 ? 'Aproximar 2x' : 'Voltar para 1x'}
              className={`h-9 w-9 rounded-full text-xs font-semibold ${zoom === 2 ? 'bg-amber-300 text-black' : 'bg-black/50 text-white'}`}>
              {zoom}x
            </button>
          )}
          {trilha && lentes.length > 1 && (
            <button type="button" onClick={trocarCamera} aria-label="Trocar câmera"
              className="h-9 w-9 rounded-full flex items-center justify-center bg-black/50 text-white">
              <SwitchCamera className="h-4 w-4" />
            </button>
          )}
          {recursos.torch && (
            <button type="button" onClick={alternarLanterna} aria-label="Lanterna"
              className={`h-9 w-9 rounded-full flex items-center justify-center ${lanterna ? 'bg-amber-300 text-black' : 'bg-black/50 text-white'}`}>
              <Flashlight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      {fase === 'lendo' && !verde && (
        <p className="mt-2 text-[12px] leading-snug text-gray-500 dark:text-gray-400">
          Embaçado? Afaste um pouco o celular{recursos.zoom2x ? ', use o 2x' : ''} ou toque na imagem para focar.
          {lentes.length > 1 && ' Se continuar, troque a câmera.'}
        </p>
      )}
      {IPHONE && fase === 'abrindo' && (
        <p className="mt-2 text-[12px] leading-snug text-gray-500 dark:text-gray-400">
          Para o iPhone não perguntar toda vez: <strong className="font-medium">Ajustes › Apps › Safari › Câmera › Permitir</strong>.
        </p>
      )}
    </div>
  );
}
