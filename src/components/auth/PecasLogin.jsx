// Peças das telas de entrada (login, criar senha, redefinir senha) — mesmo visual
// nos dois portais. Os textos/vitrine de cada portal ficam em portaisLogin.js.
//  - CascaLogin: fundo da marca, "Voltar", coluna do formulário (entrada em
//    cascata) e a vitrine do portal (≥lg) no lado dele; rodapé de confiança.
//  - MarcaLogin / TituloLogin / ItemLogin: cabeçalho e blocos da coluna.
//  - CampoLogin / CampoSenhaLogin (olho + aviso de Caps Lock) / BotaoLogin /
//    ErroLogin / AvisoLogin: formulário e mensagens.
// Sempre no visual escuro da marca (verde #10766E + amarelo #FBB91F, títulos em
// Sora), independente do tema do portal. Cores explícitas (slate/branco com
// opacidade): o index.css repinta `gray-*` e `bg-white` no tema escuro.
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
// `Motion` (maiúsculo): o lint não enxerga `motion.div` em JSX como uso da variável
import { AnimatePresence, motion as Motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, Lock, ShieldCheck } from 'lucide-react';
import LogoCCI from '../ui/LogoCCI';
import { VERSAO_ATUAL } from '../../lib/novidades';
import { PORTAIS } from './portaisLogin';

// campo-login: neutraliza o fundo claro do preenchimento automático (index.css)
const CAMPO = 'campo-login h-12 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-11 text-base text-white placeholder:text-slate-500 '
  + 'transition-colors focus:border-primary-400/70 focus:bg-white/[0.06] focus:outline-none focus:ring-4 focus:ring-primary-500/15 sm:text-sm';
const ROTULO = 'block text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-300';
const ICONE_CAMPO = 'pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500';

// Entrada em cascata dos blocos da coluna (ItemLogin)
const CASCATA = { dentro: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } } };
const ITEM = { fora: { opacity: 0, y: 10 }, dentro: { opacity: 1, y: 0, transition: { duration: 0.45, ease: [0.2, 0.8, 0.2, 1] } } };

// portal: 'admin' | 'cliente' (textos e vitrine). lado: força o lado da vitrine
// ('esquerda' | 'direita') quando a tela não deve trocar de lado.
export function CascaLogin({ portal, lado, voltar = { href: '/', rotulo: 'Voltar ao site' }, children }) {
  const cfg = PORTAIS[portal];
  const semMovimento = useReducedMotion();
  const ladoVitrine = lado || cfg.vitrine;
  const vitrine = <Vitrine key={portal} cfg={cfg} semMovimento={semMovimento} />;

  return (
    <div className="relative flex min-h-[100dvh] overflow-hidden bg-[#060b11] text-slate-100 antialiased selection:bg-primary-500/40 selection:text-white">
      {/* Fundo: auroras na cor da marca + um toque do amarelo */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-48 left-1/2 h-[620px] w-[1100px] -translate-x-1/2 rounded-full bg-primary-600/25 blur-[150px]" />
        <div className="absolute bottom-[-18%] left-[-10%] h-[460px] w-[620px] rounded-full bg-primary-500/15 blur-[140px]" />
        <div className="absolute right-[-8%] top-[38%] h-[300px] w-[420px] rounded-full bg-accent-400/[0.07] blur-[130px]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(6,11,17,0.55)_70%,#060b11_100%)]" />
      </div>

      <Link to={voltar.href}
        className="absolute left-5 top-5 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[12px] font-medium text-slate-300 backdrop-blur transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> {voltar.rotulo}
      </Link>

      {ladoVitrine === 'esquerda' && vitrine}

      <div className="relative flex min-h-[100dvh] flex-1 flex-col px-6 pb-6 pt-20 sm:px-10 lg:min-h-0 lg:w-1/2 lg:flex-none lg:px-16 lg:pt-6 xl:px-24">
        <Motion.div className="mx-auto my-auto w-full max-w-sm"
          variants={CASCATA} initial={semMovimento ? false : 'fora'} animate="dentro">
          {children}
        </Motion.div>

        {/* Rodapé de confiança */}
        <div className="mx-auto mt-6 flex w-full max-w-sm flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11.5px] text-slate-500">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-primary-400" aria-hidden="true" /> Conexão segura</span>
          <span aria-hidden="true">·</span>
          <Link to="/politica-privacidade" className="transition-colors hover:text-slate-300">Privacidade</Link>
          {VERSAO_ATUAL && (<><span aria-hidden="true">·</span><span className="tabular-nums">v{VERSAO_ATUAL}</span></>)}
        </div>
      </div>

      {ladoVitrine === 'direita' && vitrine}
    </div>
  );
}

// Bloco da coluna que entra em cascata (use um por "parágrafo" da tela)
export function ItemLogin({ className = '', children }) {
  return <Motion.div variants={ITEM} className={className}>{children}</Motion.div>;
}

export function MarcaLogin({ marca, selo }) {
  return (
    <ItemLogin>
      <Link to="/" className="mb-10 flex w-fit items-center gap-3">
        <LogoCCI className="h-11 w-11" title={marca} />
        <div className="leading-none">
          <p className="font-display text-[16px] font-semibold tracking-tight text-white">{marca}</p>
          <p className="mt-1 text-[10px] uppercase tracking-[0.2em] text-slate-400">{selo}</p>
        </div>
      </Link>
    </ItemLogin>
  );
}

export function TituloLogin({ sobre, titulo, texto }) {
  return (
    <ItemLogin>
      {sobre && <p className="mb-2 truncate text-sm font-medium text-primary-300">{sobre}</p>}
      <h1 className="font-display text-[2rem] font-semibold leading-tight tracking-tight text-white sm:text-[2.35rem]">{titulo}</h1>
      {texto && <p className="mb-8 mt-2 text-[15px] leading-relaxed text-slate-400">{texto}</p>}
    </ItemLogin>
  );
}

// Campo com rótulo e ícone. `acao`: link à direita do rótulo; `aviso`: linha abaixo.
export function CampoLogin({ rotulo, icone, acao, aviso, className = '', ...entrada }) {
  const id = useId();
  const Icone = icone;
  return (
    <ItemLogin>
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={id} className={ROTULO}>{rotulo}</label>
        {acao}
      </div>
      <div className="relative">
        {Icone && <Icone className={ICONE_CAMPO} aria-hidden="true" />}
        <input id={id} {...entrada} className={`${CAMPO} pr-4 ${className}`} />
      </div>
      {aviso}
    </ItemLogin>
  );
}

// Senha: cadeado, botão de mostrar/ocultar e aviso de Caps Lock.
export function CampoSenhaLogin({ rotulo = 'Senha', acao, onChange, ...entrada }) {
  const id = useId();
  const [ver, setVer] = useState(false);
  const [caps, setCaps] = useState(false);
  const tecla = (e) => setCaps(!!e.getModifierState?.('CapsLock'));
  return (
    <ItemLogin>
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={id} className={ROTULO}>{rotulo}</label>
        {acao}
      </div>
      <div className="relative">
        <Lock className={ICONE_CAMPO} aria-hidden="true" />
        <input id={id} {...entrada} type={ver ? 'text' : 'password'}
          onChange={(e) => onChange(e.target.value)} onKeyDown={tecla} onKeyUp={tecla} onBlur={() => setCaps(false)}
          aria-describedby={caps ? `${id}-caps` : undefined} className={`${CAMPO} pr-12`} />
        <button type="button" onClick={() => setVer(v => !v)} aria-pressed={ver}
          aria-label={ver ? 'Ocultar senha' : 'Mostrar senha'} title={ver ? 'Ocultar senha' : 'Mostrar senha'}
          className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white">
          {ver ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {caps && (
        <p id={`${id}-caps`} className="mt-1.5 flex items-center gap-1.5 text-[12px] font-medium text-accent-300">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /> Caps Lock está ligado
        </p>
      )}
    </ItemLogin>
  );
}

export function BotaoLogin({ loading = false, textoCarregando = 'Entrando…', disabled = false, children }) {
  return (
    <ItemLogin>
      <button type="submit" disabled={loading || disabled}
        className="group relative flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-primary-600 text-sm font-semibold text-white shadow-[0_10px_30px_-10px_rgba(16,118,110,0.9),inset_0_1px_0_rgba(255,255,255,0.25)] transition-all hover:bg-primary-500 focus:outline-none focus-visible:ring-4 focus-visible:ring-primary-400/40 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70">
        {/* brilho que atravessa o botão ao passar o mouse */}
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -skew-x-12 bg-white/20 opacity-0 blur-md transition-all duration-700 group-hover:left-full group-hover:opacity-100" />
        {loading ? (
          <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {textoCarregando}</>
        ) : (
          <>{children} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" /></>
        )}
      </button>
    </ItemLogin>
  );
}

// Erro do formulário: treme de leve e é anunciado ao leitor de tela.
export function ErroLogin({ erro }) {
  const semMovimento = useReducedMotion();
  return (
    <AnimatePresence>
      {erro && (
        <Motion.div key={erro} role="alert"
          initial={{ opacity: 0, y: -6 }} animate={semMovimento ? { opacity: 1, y: 0 } : { opacity: 1, y: 0, x: [0, -6, 6, -4, 4, 0] }}
          exit={{ opacity: 0 }} transition={{ duration: 0.35 }}
          className="flex items-start gap-2.5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-3">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-rose-300" aria-hidden="true" />
          <p className="text-[13px] leading-snug text-rose-200">{erro}</p>
        </Motion.div>
      )}
    </AnimatePresence>
  );
}

// Cartão de mensagem (link enviado, link inválido, senha criada…).
const TOM_AVISO = {
  ok: 'border-primary-400/30 bg-primary-500/10 text-primary-300',
  alerta: 'border-accent-400/30 bg-accent-400/10 text-accent-300',
  erro: 'border-rose-400/30 bg-rose-500/10 text-rose-300',
  neutro: 'border-white/10 bg-white/[0.04] text-slate-300',
};
export function AvisoLogin({ tom = 'neutro', icone, titulo, children, acao }) {
  const Icone = icone;
  return (
    <ItemLogin>
      <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5" role={tom === 'erro' ? 'alert' : 'status'}>
        <div className="flex items-start gap-3.5">
          {Icone && (
            <span className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl border ${TOM_AVISO[tom]}`}>
              <Icone className="h-5 w-5" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-white">{titulo}</p>
            {children && <div className="mt-1 text-[13px] leading-relaxed text-slate-400">{children}</div>}
          </div>
        </div>
        {acao && <div className="mt-4">{acao}</div>}
      </div>
    </ItemLogin>
  );
}

// ─── Vitrine: destaques do portal, girando sozinhos ─────────────
const DURACAO = 6500;

function Vitrine({ cfg, semMovimento }) {
  const { slides } = cfg;
  const [i, setI] = useState(0);
  const [pausado, setPausado] = useState(false);
  const girando = !semMovimento && !pausado;

  useEffect(() => {
    if (!girando) return undefined;
    const t = setTimeout(() => setI(v => (v + 1) % slides.length), DURACAO);
    return () => clearTimeout(t);
  }, [i, girando, slides.length]);

  const s = slides[i];

  return (
    <aside aria-label={`Destaques do ${cfg.selo}`}
      onMouseEnter={() => setPausado(true)} onMouseLeave={() => setPausado(false)}
      className="relative hidden lg:block lg:w-1/2 lg:flex-none">
      {/* Painel emoldurado (mesma linguagem da moldura do portal) */}
      <div className="absolute inset-3 flex flex-col overflow-hidden rounded-[28px] border border-white/10 bg-gradient-to-br from-white/[0.07] via-white/[0.02] to-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="absolute left-1/4 top-1/4 h-96 w-96 rounded-full bg-primary-500/20 blur-3xl" />
          <div className="absolute bottom-[12%] right-[12%] h-72 w-72 rounded-full bg-primary-700/30 blur-3xl" />
          <div className="absolute inset-0 opacity-[0.05]"
            style={{ backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)', backgroundSize: '44px 44px', maskImage: 'radial-gradient(ellipse at center, #000 30%, transparent 75%)', WebkitMaskImage: 'radial-gradient(ellipse at center, #000 30%, transparent 75%)' }} />
        </div>

        <div className="relative flex flex-1 flex-col items-center justify-center px-10 py-10">
          <AnimatePresence mode="wait">
            <Motion.div key={i} className="w-full max-w-md"
              initial={semMovimento ? { opacity: 0 } : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={semMovimento ? { opacity: 0 } : { opacity: 0, y: -12 }}
              transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}>
              <div className="relative mx-auto mb-14 w-full max-w-[23rem]">
                <Miniatura mock={s.mock} />
                {/* Selo flutuante */}
                <Motion.div aria-hidden="true"
                  animate={semMovimento ? undefined : { y: [0, -7, 0] }}
                  transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
                  className="absolute -bottom-9 -right-9 rounded-2xl border border-white/10 bg-[#0c1620]/90 px-4 py-2.5 shadow-2xl backdrop-blur">
                  <p className="font-display text-xl font-semibold leading-none text-accent-300">{s.selo.valor}</p>
                  <p className="mt-1 text-[10.5px] uppercase tracking-wider text-slate-400">{s.selo.rotulo}</p>
                </Motion.div>
              </div>

              <p className="mb-2 text-center text-[11px] font-semibold uppercase tracking-[0.2em] text-primary-300">{s.sobre}</p>
              <h2 className="text-balance text-center font-display text-[1.75rem] font-semibold leading-tight tracking-tight text-white">{s.titulo}</h2>
              <p className="mx-auto mt-3 max-w-sm text-center text-[14.5px] leading-relaxed text-slate-400">{s.texto}</p>
            </Motion.div>
          </AnimatePresence>
        </div>

        <div className="relative flex items-center justify-between px-8 pb-6">
          <p className="text-[10.5px] uppercase tracking-[0.18em] text-slate-500">CCI Consultoria · BPO para redes de postos</p>
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Destaques">
            {slides.map((sl, k) => (
              <button key={sl.titulo} type="button" role="tab" aria-selected={k === i} aria-label={sl.titulo}
                onClick={() => setI(k)}
                className={`relative h-1.5 overflow-hidden rounded-full transition-all duration-300 ${k === i ? 'w-9 bg-white/20' : 'w-1.5 bg-white/20 hover:bg-white/40'}`}>
                {k === i && (girando
                  ? <Motion.span key={`p-${i}`} className="absolute inset-y-0 left-0 rounded-full bg-primary-300"
                      initial={{ width: 0 }} animate={{ width: '100%' }} transition={{ duration: DURACAO / 1000, ease: 'linear' }} />
                  : <span className="absolute inset-0 rounded-full bg-primary-300" />)}
              </button>
            ))}
          </div>
        </div>
        <p className="pointer-events-none absolute bottom-1.5 left-0 right-0 text-center text-[9.5px] text-slate-600">Imagens ilustrativas</p>
      </div>
    </aside>
  );
}

// Miniaturas ilustrativas da vitrine (desenhadas aqui; nenhum dado real).
const TOM = {
  ok: 'bg-primary-400/15 text-primary-200 ring-primary-300/25',
  info: 'bg-accent-400/15 text-accent-200 ring-accent-300/25',
  alerta: 'bg-rose-400/15 text-rose-200 ring-rose-300/25',
  neutro: 'bg-white/[0.07] text-slate-300 ring-white/10',
};
const PONTO = { ok: 'bg-primary-300', info: 'bg-accent-300', alerta: 'bg-rose-300', neutro: 'bg-slate-500' };

function Miniatura({ mock }) {
  return (
    <div aria-hidden="true"
      className="rounded-2xl border border-white/10 bg-[#0c1620]/80 p-4 shadow-[0_30px_60px_-20px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[12px] font-semibold text-slate-200">{mock.titulo}</p>
        <span className="flex gap-1"><i className="h-1.5 w-1.5 rounded-full bg-white/15" /><i className="h-1.5 w-1.5 rounded-full bg-white/15" /><i className="h-1.5 w-1.5 rounded-full bg-white/15" /></span>
      </div>

      {mock.tipo === 'lista' && (
        <ul className="space-y-1.5">
          {mock.itens.map(it => (
            <li key={it.r} className="flex items-center gap-2.5 rounded-xl bg-white/[0.03] px-3 py-2">
              <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${PONTO[it.tom]}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-medium text-slate-100">{it.r}</span>
                <span className="block truncate text-[10.5px] text-slate-500">{it.d}</span>
              </span>
              <span className={`flex-shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-semibold ring-1 ring-inset ${TOM[it.tom]}`}>{it.chip}</span>
            </li>
          ))}
        </ul>
      )}

      {mock.tipo === 'barras' && (
        <div>
          <div className="flex items-end justify-between">
            <p className="font-display text-2xl font-semibold tracking-tight text-white">{mock.valor}</p>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${TOM.ok}`}>{mock.delta}</span>
          </div>
          <div className="mt-4 flex h-28 items-end gap-2 border-b border-white/10">
            {mock.barras.map((h, k) => (
              <span key={k} style={{ height: `${h}%` }}
                className={`flex-1 rounded-t-md ${k === mock.barras.length - 1 ? 'bg-accent-400' : 'bg-primary-500/70'}`} />
            ))}
          </div>
          <div className="mt-1.5 flex justify-between text-[9.5px] text-slate-600">
            {['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].slice(0, mock.barras.length).map((d, k) => <span key={k} className="flex-1 text-center">{d}</span>)}
          </div>
        </div>
      )}

      {mock.tipo === 'linhas' && (
        <ul className="space-y-2.5">
          {mock.linhas.map(l => (
            <li key={l.r}>
              <div className="mb-1 flex items-center justify-between text-[11.5px]">
                <span className={l.forte ? 'font-semibold text-white' : 'text-slate-400'}>{l.r}</span>
                <span className={`tabular-nums ${l.forte ? 'font-semibold text-accent-300' : 'text-slate-400'}`}>{l.v}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                <span style={{ width: `${l.p}%` }} className={`block h-full rounded-full ${l.forte ? 'bg-accent-400' : 'bg-primary-500/70'}`} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
