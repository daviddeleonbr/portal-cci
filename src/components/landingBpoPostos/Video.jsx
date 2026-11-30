// SEÇÃO DO VÍDEO COMERCIAL — logo depois do Hero (2ª seção). Ficava depois do
// problema, mas no celular isso eram ~6 telas de rolagem; o vídeo já abre
// contando o problema, então funciona sozinho no início.
//
// O arquivo entra por config.js (VIDEO_SRC / VIDEO_POSTER). Enquanto não chega,
// a seção aparece com a capa provisória e o botão avisa "vídeo em breve" — NÃO
// colocar vídeo de banco no lugar.
//
// Player próprio (sem os controles nativos): reprodução só por clique, sem
// autoplay, preload="none" (nenhum byte do vídeo é baixado antes da interação),
// proporção original preservada (lida dos metadados; object-contain).
//
// Entrada: três peças (caixa, extrato, LMC) chegam de fora, encaixam formando
// uma "cortina" sobre o quadro, um fio as conecta e elas se abrem revelando o
// player. O botão de play só pulsa depois disso. O clique funciona desde o
// início — a cortina não bloqueia o ponteiro.

import { useEffect, useRef, useState } from 'react';
import { motion, useInView, useReducedMotion } from 'framer-motion';
import { MENSAGENS, VIDEO_POSTER, VIDEO_SRC } from './config';
import { track } from './contato';
import { BotaoWhats, Container, IconeCheck, Rotulo } from './primitivos';

const SUAVE = [0.22, 1, 0.36, 1];

function mmss(s) {
  if (!Number.isFinite(s)) return '0:00';
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

// ─── Ícones dos controles ────────────────────────────────────────────────
const IcPlay = ({ className }) => <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z" /></svg>;
const IcPause = ({ className }) => <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.5" height="14" rx="1" /><rect x="13.5" y="5" width="4.5" height="14" rx="1" /></svg>;
const IcSom = ({ className, mudo }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" fill="currentColor" />
    {mudo ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11" />}
  </svg>
);
const IcTela = ({ className }) => <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" /></svg>;

// ─── Capa provisória (sem VIDEO_POSTER) ──────────────────────────────────
function CapaProvisoria() {
  return (
    <div className="absolute inset-0 bg-[#1F2B3A]">
      <div
        className="absolute inset-0 opacity-60"
        style={{ backgroundImage: 'linear-gradient(rgba(247,247,247,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(247,247,247,0.05) 1px, transparent 1px)', backgroundSize: '44px 44px' }}
        aria-hidden="true"
      />
      <svg viewBox="0 0 531 533" className="absolute right-[5%] top-1/2 h-[62%] -translate-y-1/2 opacity-[0.22]" aria-hidden="true">
        <polygon points="0,37 218,37 218,250" fill="#FCB61A" />
        <polygon points="222,0 531,0 531,308" fill="#0E766D" />
        <polygon points="194,273 458,273 458,532" fill="#0E766D" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 p-4 sm:p-7 lg:p-9">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#FCB61A] sm:text-[11px]">Apresentação · BPO CCI</p>
        <p className="font-display mt-1.5 hidden max-w-[62%] text-xl font-semibold leading-[1.12] tracking-[-0.02em] text-[#F7F7F7] sm:block lg:text-[1.9rem]">
          Fechamento de caixas, conciliação de extratos e LMC
        </p>
      </div>
    </div>
  );
}

// ─── Player ──────────────────────────────────────────────────────────────
function PlayerVideo({ destaque }) {
  const videoRef = useRef(null);
  const quadroRef = useRef(null);
  const timerRef = useRef(null);
  const marcos = useRef({});
  // capa → (clique) → tocando ⇄ pausado → fim | erro
  const [estado, setEstado] = useState('capa');
  const [tempo, setTempo] = useState(0);
  const [duracao, setDuracao] = useState(0);
  const [mudo, setMudo] = useState(false);
  const [esperando, setEsperando] = useState(false);
  const [proporcao, setProporcao] = useState(16 / 9);
  const [controles, setControles] = useState(true);
  const semVideo = !VIDEO_SRC;
  const iniciou = estado !== 'capa' && estado !== 'erro';

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const acordarControles = () => {
    setControles(true);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setControles(false), 2600);
  };

  const tocar = () => {
    const v = videoRef.current;
    if (!v || semVideo) return;
    if (estado === 'capa') { track('video_play'); setEsperando(true); }
    const p = v.play();
    if (p?.catch) p.catch(() => { setEsperando(false); setEstado(e => (e === 'capa' ? 'erro' : e)); });
    acordarControles();
  };
  const alternar = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) tocar(); else v.pause();
  };
  const buscar = (s) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = s;
    setTempo(s);
    acordarControles();
  };
  const alternarSom = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMudo(v.muted);
  };
  const telaCheia = () => {
    const q = quadroRef.current; const v = videoRef.current;
    if (document.fullscreenElement) { document.exitFullscreen?.(); return; }
    if (q?.requestFullscreen) q.requestFullscreen().catch(() => {});
    else v?.webkitEnterFullscreen?.(); // iPhone: só o <video> entra em tela cheia
  };

  const aoAtualizar = () => {
    const v = videoRef.current;
    if (!v) return;
    setTempo(v.currentTime);
    const pct = v.duration ? (v.currentTime / v.duration) * 100 : 0;
    [25, 50, 75].forEach((m) => {
      if (pct >= m && !marcos.current[m]) { marcos.current[m] = true; track(`video_${m}`); }
    });
  };
  const aoMetadados = () => {
    const v = videoRef.current;
    if (!v) return;
    setDuracao(v.duration || 0);
    if (v.videoWidth && v.videoHeight) setProporcao(v.videoWidth / v.videoHeight);
  };

  const mostraControles = iniciou && (controles || estado !== 'tocando');
  const pct = duracao ? Math.min(100, (tempo / duracao) * 100) : 0;
  const botaoCtl = 'grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#F7F7F7] transition-colors hover:bg-[#F7F7F7]/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FCB61A]';

  return (
    <div
      ref={quadroRef}
      onPointerMove={acordarControles}
      onFocus={acordarControles}
      style={{ aspectRatio: proporcao, maxHeight: '82svh' }}
      className="lp-quadro group/player relative w-full overflow-hidden rounded-[14px] bg-[#000000] sm:rounded-[18px]"
    >
      {!semVideo && (
        <video
          ref={videoRef}
          src={VIDEO_SRC}
          preload="none"
          playsInline
          className="absolute inset-0 h-full w-full object-contain"
          onClick={alternar}
          onPlay={() => setEstado('tocando')}
          onPlaying={() => setEsperando(false)}
          onWaiting={() => setEsperando(true)}
          onPause={() => setEstado(e => (e === 'tocando' ? 'pausado' : e))}
          onEnded={() => { setEstado('fim'); setControles(true); track('video_fim'); }}
          onTimeUpdate={aoAtualizar}
          onLoadedMetadata={aoMetadados}
          onError={() => { setEsperando(false); setEstado(e => (e === 'capa' ? e : 'erro')); }}
        >
          Seu navegador não reproduz este vídeo.
        </video>
      )}

      {/* Capa + botão central (antes do 1º play) */}
      {estado === 'capa' && (
        <div className="absolute inset-0">
          {VIDEO_POSTER
            ? <img src={VIDEO_POSTER} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
            : <CapaProvisoria />}
          <div className="absolute inset-0 bg-[#0D1117]/25" aria-hidden="true" />
          <button
            type="button"
            onClick={tocar}
            aria-disabled={semVideo}
            aria-label={semVideo ? 'Vídeo de apresentação disponível em breve' : 'Reproduzir o vídeo de apresentação do BPO da CCI'}
            className={`absolute inset-0 grid place-items-center focus-visible:outline-none ${semVideo ? 'cursor-default' : 'cursor-pointer'} group/play`}
          >
            <span className="relative grid place-items-center">
              {destaque && !semVideo && <span className="lp-onda absolute h-full w-full rounded-full border-2 border-[#FCB61A]" aria-hidden="true" />}
              <motion.span
                initial={false}
                animate={destaque ? { scale: [1, 1.1, 1] } : { scale: 1 }}
                transition={{ duration: 0.9, ease: SUAVE }}
                className={`relative grid h-[68px] w-[68px] place-items-center rounded-full shadow-[0_18px_40px_-12px_rgba(0,0,0,0.7)] transition-transform duration-300 sm:h-[92px] sm:w-[92px] ${semVideo ? 'bg-[#F7F7F7]/15 text-[#F7F7F7]/70 backdrop-blur' : 'bg-[#FCB61A] text-[#0D1117] group-hover/play:scale-105 group-focus-visible/play:ring-4 group-focus-visible/play:ring-[#F7F7F7]'}`}
              >
                <IcPlay className="ml-1 h-7 w-7 sm:h-9 sm:w-9" />
              </motion.span>
            </span>
            {semVideo && (
              <span className="absolute right-3 top-3 whitespace-nowrap rounded-full bg-[#0D1117]/80 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#F7F7F7]/80 sm:right-5 sm:top-5 sm:text-[10.5px]">
                Vídeo em breve
              </span>
            )}
          </button>
        </div>
      )}

      {esperando && estado !== 'erro' && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center" role="status" aria-label="Carregando vídeo">
          <span className="h-10 w-10 animate-spin rounded-full border-2 border-[#F7F7F7]/25 border-t-[#FCB61A]" />
        </div>
      )}

      {estado === 'erro' && (
        <div className="absolute inset-0 grid place-items-center bg-[#0D1117] p-6 text-center">
          <p className="max-w-xs text-sm text-[#F7F7F7]/75">Não foi possível carregar o vídeo agora. Fale com a gente pelo WhatsApp que apresentamos o serviço para você.</p>
        </div>
      )}

      {estado === 'fim' && (
        <div className="absolute inset-0 grid place-items-center bg-[#0D1117]/70">
          <button type="button" onClick={() => { buscar(0); tocar(); }} className="rounded-full border border-[#F7F7F7]/30 px-5 py-2.5 text-sm font-semibold text-[#F7F7F7] hover:border-[#F7F7F7]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FCB61A]">
            ↻ Assistir de novo
          </button>
        </div>
      )}

      {/* Controles */}
      {iniciou && (
        <div className={`absolute inset-x-0 bottom-0 bg-[linear-gradient(transparent,rgba(13,17,23,0.85))] px-2 pb-1.5 pt-10 transition-opacity duration-300 focus-within:opacity-100 sm:px-4 sm:pb-3 ${mostraControles ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
          <div className="relative mx-2 h-1 rounded-full bg-[#F7F7F7]/25">
            <div className="absolute inset-y-0 left-0 rounded-full bg-[#FCB61A]" style={{ width: `${pct}%` }} />
            <span className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#FCB61A] shadow" style={{ left: `${pct}%` }} aria-hidden="true" />
            <input
              type="range" min={0} max={duracao || 0} step={0.1} value={tempo}
              onChange={e => buscar(Number(e.target.value))}
              aria-label="Progresso do vídeo" aria-valuetext={`${mmss(tempo)} de ${mmss(duracao)}`}
              className="lp-faixa absolute -inset-y-3 inset-x-0 w-full cursor-pointer opacity-0"
            />
          </div>
          <div className="mt-1 flex items-center gap-1">
            <button type="button" onClick={alternar} className={botaoCtl} aria-label={estado === 'tocando' ? 'Pausar' : 'Reproduzir'}>
              {estado === 'tocando' ? <IcPause className="h-5 w-5" /> : <IcPlay className="h-5 w-5" />}
            </button>
            <span className="font-mono text-[11px] tabular-nums text-[#F7F7F7]/80">{mmss(tempo)} <span className="text-[#F7F7F7]/40">/ {mmss(duracao)}</span></span>
            <span className="flex-1" />
            <button type="button" onClick={alternarSom} className={botaoCtl} aria-label={mudo ? 'Ativar o som' : 'Silenciar'} aria-pressed={mudo}>
              <IcSom className="h-5 w-5" mudo={mudo} />
            </button>
            <button type="button" onClick={telaCheia} className={botaoCtl} aria-label="Tela cheia">
              <IcTela className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Cortina de entrada ──────────────────────────────────────────────────
const PECAS = [
  { titulo: 'Fechamento de caixa', valor: 'R$ 18.640,00', de: { x: '-70%', y: '-40%', rotate: -10 }, sai: '-102%' },
  { titulo: 'Extrato bancário', valor: 'R$ 18.412,30', de: { x: '0%', y: '70%', rotate: 6 }, sai: '102%' },
  { titulo: 'LMC', valor: '4.812 L', de: { x: '70%', y: '-40%', rotate: 10 }, sai: '-102%' },
];

function Cortina({ etapa }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex overflow-hidden rounded-[14px] sm:rounded-[18px]" aria-hidden="true">
      {PECAS.map((p, i) => (
        <motion.div
          key={p.titulo}
          initial={{ ...p.de, opacity: 0 }}
          animate={
            etapa === 0 ? { ...p.de, opacity: 0 }
              : etapa === 1 ? { x: '0%', y: '0%', rotate: 0, opacity: 1 }
                : { x: '0%', y: p.sai, rotate: 0, opacity: 1 }
          }
          transition={{ duration: etapa === 2 ? 0.8 : 0.9, delay: i * 0.09, ease: SUAVE }}
          className="relative flex h-full flex-1 flex-col justify-center border-r border-[#F7F7F7]/[0.08] bg-[#161B22] px-3 last:border-r-0 sm:px-6"
        >
          <p className="font-mono text-[9px] uppercase leading-tight tracking-[0.1em] text-[#F7F7F7]/45 sm:text-[10.5px] sm:tracking-[0.14em]">{p.titulo}</p>
          <p className="mt-1 font-mono text-[11px] font-medium tabular-nums text-[#F7F7F7] sm:text-xl">{p.valor}</p>
          <motion.span
            initial={{ scale: 0 }}
            animate={{ scale: etapa >= 1 ? 1 : 0 }}
            transition={{ delay: 0.75 + i * 0.12, type: 'spring', stiffness: 420, damping: 20 }}
            className="mt-2 grid h-5 w-5 place-items-center rounded-full bg-[#0E766D] text-[#F7F7F7] sm:mt-3 sm:h-6 sm:w-6"
          >
            <IconeCheck className="h-3 w-3" />
          </motion.span>
        </motion.div>
      ))}
      {/* Fio que conecta as três peças */}
      <motion.span
        initial={{ scaleX: 0, opacity: 0 }}
        animate={{ scaleX: etapa === 1 ? 1 : 0, opacity: etapa === 1 ? 1 : 0 }}
        transition={{ duration: 0.6, delay: etapa === 1 ? 0.6 : 0, ease: SUAVE }}
        className="absolute inset-x-[8%] top-[22%] h-px origin-left bg-[#FCB61A]"
      />
    </div>
  );
}

export default function SecaoVideo() {
  const reduzido = !!useReducedMotion();
  const ref = useRef(null);
  const visivel = useInView(ref, { amount: 0.35, once: true });
  // 0 fora de cena · 1 peças encaixadas · 2 cortina abrindo · 3 player em destaque
  const [etapa, setEtapa] = useState(() => (reduzido ? 3 : 0));

  useEffect(() => {
    if (!visivel || reduzido) return undefined;
    const ts = [setTimeout(() => setEtapa(1), 60), setTimeout(() => setEtapa(2), 1500), setTimeout(() => setEtapa(3), 2300)];
    return () => ts.forEach(clearTimeout);
  }, [visivel, reduzido]);

  return (
    <section id="video" className="relative scroll-mt-16 overflow-hidden bg-[#0D1117] py-16 sm:py-28">
      <Container>
        <div className="mx-auto max-w-3xl text-center">
          <Rotulo escuro className="justify-center">Apresentação</Rotulo>
          <h2 className="font-display mt-5 text-[2rem] font-bold leading-[1.08] tracking-[-0.03em] text-[#F7F7F7] sm:text-[2.6rem] lg:text-[3.1rem]">
            Existe uma maneira mais inteligente de cuidar dessas rotinas.
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-[1.02rem] leading-relaxed text-[#F7F7F7]/70 sm:text-lg">
            Conheça como a CCI pode assumir o fechamento de caixas, a conciliação de extratos e o LMC do seu posto.
          </p>
        </div>

        <div ref={ref} className="relative mx-auto mt-9 w-full max-w-[1000px] sm:mt-16">
          {/* Luz ao redor do player */}
          <motion.div
            initial={false}
            animate={{ opacity: etapa >= 2 ? 1 : 0 }}
            transition={{ duration: 1.2 }}
            className="pointer-events-none absolute -inset-6 rounded-[40px] bg-[#0E766D]/35 blur-3xl sm:-inset-10"
            aria-hidden="true"
          />
          {/* Moldura */}
          <motion.div
            initial={false}
            animate={{ opacity: etapa >= 1 ? 1 : 0, scale: etapa >= 1 ? 1 : 0.96 }}
            transition={{ duration: 0.7, ease: SUAVE }}
            className="relative rounded-[18px] border border-[#F7F7F7]/[0.12] bg-[#161B22] p-1 shadow-[0_50px_100px_-40px_rgba(0,0,0,0.9)] sm:rounded-[24px] sm:p-1.5"
          >
            {/* Marcas de registro nos cantos */}
            {['-left-2 -top-2 border-l border-t', '-right-2 -top-2 border-r border-t', '-left-2 -bottom-2 border-l border-b', '-right-2 -bottom-2 border-r border-b'].map(c => (
              <span key={c} className={`pointer-events-none absolute hidden h-4 w-4 border-[#FCB61A] sm:block ${c}`} aria-hidden="true" />
            ))}
            <div className="relative">
              <PlayerVideo destaque={etapa === 3} />
              {etapa < 3 && <Cortina etapa={etapa} />}
            </div>
          </motion.div>
        </div>

        <div id="video-cta" className="mx-auto mt-10 flex max-w-2xl flex-col items-center gap-5 text-center sm:mt-16 sm:gap-6">
          <p className="font-display text-xl font-semibold leading-snug tracking-[-0.015em] text-[#F7F7F7] sm:text-2xl">
            Agora que você conhece a proposta, vamos conversar sobre a operação do seu posto?
          </p>
          <BotaoWhats mensagem={MENSAGENS.video} origem="video" tamanho="lg" className="w-full sm:w-auto">Quero conversar com a CCI</BotaoWhats>
        </div>
      </Container>
    </section>
  );
}
