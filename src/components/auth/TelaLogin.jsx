// Tela de login dos dois portais (admin e cliente): mesmo esqueleto, textos e
// vitrine próprios de cada um (PORTAIS). As páginas (Login / ClienteLogin) ficam
// só com a regra de entrar; aqui mora o visual.
//  - Formulário: saudação pela hora, ícones nos campos, autocomplete correto,
//    aviso de Caps Lock, mostrar senha, "Lembrar meu e-mail" (guarda só o
//    e-mail neste navegador), erro com destaque e leitor de tela.
//  - Vitrine (≥lg): painel emoldurado com 3 destaques do portal que giram
//    sozinhos (pausa com o mouse em cima; pontos clicáveis). As miniaturas são
//    ilustrativas — desenhadas aqui, sem dado real.
//  - Sempre no visual escuro da marca (verde #10766E + amarelo #FBB91F, títulos
//    em Sora), independente do tema do portal. Cores explícitas (slate/branco
//    com opacidade): o index.css repinta `gray-*` e `bg-white` no tema escuro.
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
// `Motion` (maiúsculo): o lint não enxerga `motion.div` em JSX como uso da variável
import { AnimatePresence, motion as Motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Copy, Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck, X,
} from 'lucide-react';
import LogoCCI from '../ui/LogoCCI';
import * as authResetService from '../../services/authResetService';
import { VERSAO_ATUAL } from '../../lib/novidades';
import { guardarEmailLogin } from '../../lib/loginLembrado';

const PORTAIS = {
  admin: {
    marca: 'CCI Admin',
    selo: 'Portal Administrativo',
    titulo: 'Bem-vindo de volta',
    texto: 'Acesse o portal administrativo da CCI Consultoria.',
    vitrine: 'direita',
    outro: { pergunta: 'É cliente?', rotulo: 'Acessar Portal do Cliente', href: '/cliente/login' },
    reset: {
      explicacao: 'Vamos gerar um link de redefinição com validade de 1 hora. O link funciona para o seu portal (Admin ou Cliente) automaticamente.',
      semEnvio: 'O envio automático por e-mail não está ativo no momento — copie e abra a URL acima para redefinir a senha.',
    },
    slides: [
      {
        sobre: 'Operação',
        titulo: 'O BPO de todas as redes em um só lugar',
        texto: 'Tarefas, rotinas e validações de cada posto: quem está fazendo, o que venceu e o que espera a CCI.',
        selo: { valor: '92%', rotulo: 'no prazo' },
        mock: {
          tipo: 'lista', titulo: 'Tarefas de hoje',
          itens: [
            { r: 'Conciliação de caixas', d: 'Posto Centro · 1º turno', chip: 'Concluída', tom: 'ok' },
            { r: 'LMC — Medição de tanques', d: 'Posto Avenida', chip: 'Aguardando validação', tom: 'info' },
            { r: 'Contas a pagar do dia', d: 'Rede Litoral', chip: 'Em andamento', tom: 'neutro' },
            { r: 'Manifestação de notas', d: 'Posto Rodovia', chip: 'Atrasada', tom: 'alerta' },
          ],
        },
      },
      {
        sobre: 'Financeiro',
        titulo: 'Pagamentos e caixas conferidos, dia a dia',
        texto: 'Agenda de pagamentos de cada rede, conciliação dos caixas e o que ainda falta autorizar no banco.',
        selo: { valor: '18', rotulo: 'títulos hoje' },
        mock: { tipo: 'barras', titulo: 'Pagamentos da semana', valor: 'R$ 148,2 mil', delta: '3 redes', barras: [42, 66, 30, 84, 56, 22, 72] },
      },
      {
        sobre: 'Consultoria',
        titulo: 'DRE e fluxo de caixa prontos para a conversa',
        texto: 'Máscaras, mapeamentos e análise com IA para explicar o resultado de cada rede com clareza.',
        selo: { valor: 'IA', rotulo: 'análise do mês' },
        mock: {
          tipo: 'linhas', titulo: 'DRE · mês atual',
          linhas: [
            { r: 'Receita líquida', v: '100%', p: 100 },
            { r: 'Custo das vendas', v: '82%', p: 82 },
            { r: 'Lucro bruto', v: '18%', p: 18, forte: true },
            { r: 'Despesas', v: '11%', p: 11 },
            { r: 'Resultado', v: '7%', p: 7, forte: true },
          ],
        },
      },
    ],
  },
  cliente: {
    marca: 'CCI',
    selo: 'Portal do Cliente',
    titulo: 'Acesse sua conta',
    texto: 'Relatórios, serviços de BPO e documentos do seu posto em um só lugar.',
    vitrine: 'esquerda',
    outro: { pergunta: 'Acesso administrativo?', rotulo: 'Ir para Admin', href: '/admin' },
    reset: {
      explicacao: 'Vamos gerar um link de redefinição com validade de 1 hora. A redefinição só é permitida para usuários cliente ativos.',
      semEnvio: 'O envio automático por e-mail não está ativo no momento — copie o link e repasse pelo canal apropriado.',
    },
    slides: [
      {
        sobre: 'Resultado',
        titulo: 'Seu resultado, claro e em dia',
        texto: 'DRE e fluxo de caixa do seu posto, por empresa ou da rede inteira, sem planilha.',
        selo: { valor: '7%', rotulo: 'resultado do mês' },
        mock: {
          tipo: 'linhas', titulo: 'DRE · mês atual',
          linhas: [
            { r: 'Receita líquida', v: '100%', p: 100 },
            { r: 'Custo das vendas', v: '82%', p: 82 },
            { r: 'Lucro bruto', v: '18%', p: 18, forte: true },
            { r: 'Despesas', v: '11%', p: 11 },
            { r: 'Resultado', v: '7%', p: 7, forte: true },
          ],
        },
      },
      {
        sobre: 'Comercial',
        titulo: 'Vendas e margem de cada posto',
        texto: 'Combustíveis, automotivos e conveniência lado a lado, com a projeção de fechamento do mês.',
        selo: { valor: '+11%', rotulo: 'vs ano anterior' },
        mock: { tipo: 'barras', titulo: 'Lucro bruto do mês', valor: 'R$ 380 mil', delta: '4 postos', barras: [38, 52, 47, 63, 58, 71, 88] },
      },
      {
        sobre: 'BPO',
        titulo: 'O dia a dia do posto organizado',
        texto: 'Sangrias, notas, contas e tarefas num só lugar — com a CCI acompanhando junto.',
        selo: { valor: '3', rotulo: 'tarefas para hoje' },
        mock: {
          tipo: 'lista', titulo: 'Minhas tarefas',
          itens: [
            { r: 'Fechamento de caixa', d: 'Hoje · até 18:00', chip: 'A fazer', tom: 'neutro' },
            { r: 'Conferência de sangrias', d: '1º turno', chip: 'Concluída', tom: 'ok' },
            { r: 'Notas fiscais recebidas', d: '2 aguardando', chip: 'Pendente', tom: 'info' },
            { r: 'Medição de tanques (LMC)', d: 'Ontem', chip: 'Validada', tom: 'ok' },
          ],
        },
      },
    ],
  },
};

function saudacao() {
  const h = new Date().getHours();
  if (h < 5) return 'Boa noite';
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

const CAMPO = 'h-12 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-11 text-base text-white placeholder:text-slate-500 '
  + 'transition-colors focus:border-primary-400/70 focus:bg-white/[0.06] focus:outline-none focus:ring-4 focus:ring-primary-500/15 sm:text-sm';
const ROTULO = 'mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-300';

export default function TelaLogin({ portal, email, onEmail, senha, onSenha, onSubmit, loading = false, erro = '' }) {
  const cfg = PORTAIS[portal];
  const id = useId();
  const semMovimento = useReducedMotion();
  const [oi] = useState(saudacao);
  const [verSenha, setVerSenha] = useState(false);
  const [caps, setCaps] = useState(false);
  const [lembrar, setLembrar] = useState(true);
  const [resetAberto, setResetAberto] = useState(false);
  // Começa pela senha quando o e-mail já veio lembrado
  const [emailInicial] = useState(email);

  const enviar = (e) => {
    guardarEmailLogin(portal, email, lembrar);
    onSubmit(e);
  };
  const tecla = (e) => setCaps(!!e.getModifierState?.('CapsLock'));

  // Entrada em cascata dos blocos do formulário
  const cascata = semMovimento ? {} : { initial: 'fora', animate: 'dentro', variants: { dentro: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } } } };
  const item = semMovimento ? {} : { variants: { fora: { opacity: 0, y: 10 }, dentro: { opacity: 1, y: 0, transition: { duration: 0.45, ease: [0.2, 0.8, 0.2, 1] } } } };

  const formulario = (
    <div className="relative flex min-h-[100dvh] flex-1 flex-col px-6 pb-6 pt-20 sm:px-10 lg:min-h-0 lg:w-1/2 lg:flex-none lg:px-16 lg:pt-6 xl:px-24">
      <Motion.div {...cascata} className="mx-auto my-auto w-full max-w-sm">
        <Motion.div {...item}>
          <Link to="/" className="mb-10 flex w-fit items-center gap-3">
            <LogoCCI className="h-11 w-11" title={cfg.marca} />
            <div className="leading-none">
              <p className="font-display text-[16px] font-semibold tracking-tight text-white">{cfg.marca}</p>
              <p className="mt-1 text-[10px] uppercase tracking-[0.2em] text-slate-400">{cfg.selo}</p>
            </div>
          </Link>
        </Motion.div>

        <Motion.div {...item}>
          <p className="mb-2 text-sm font-medium text-primary-300">{oi}</p>
          <h1 className="font-display text-[2rem] font-semibold leading-tight tracking-tight text-white sm:text-[2.35rem]">{cfg.titulo}</h1>
          <p className="mb-8 mt-2 text-[15px] leading-relaxed text-slate-400">{cfg.texto}</p>
        </Motion.div>

        <form onSubmit={enviar} className="space-y-4">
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

          <Motion.div {...item}>
            <label htmlFor={`${id}-email`} className={ROTULO}>E-mail</label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
              <input id={`${id}-email`} name="email" type="email" required autoFocus={!emailInicial}
                autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false}
                value={email} onChange={(e) => onEmail(e.target.value)}
                aria-invalid={!!erro} placeholder="seu@email.com" className={`${CAMPO} pr-4`} />
            </div>
          </Motion.div>

          <Motion.div {...item}>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor={`${id}-senha`} className={`${ROTULO} mb-0`}>Senha</label>
              <button type="button" onClick={() => setResetAberto(true)}
                className="text-[12.5px] font-medium text-primary-300 transition-colors hover:text-primary-200">
                Esqueceu a senha?
              </button>
            </div>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
              <input id={`${id}-senha`} name="senha" type={verSenha ? 'text' : 'password'} required autoFocus={!!emailInicial}
                autoComplete="current-password"
                value={senha} onChange={(e) => onSenha(e.target.value)} onKeyDown={tecla} onKeyUp={tecla} onBlur={() => setCaps(false)}
                aria-invalid={!!erro} aria-describedby={caps ? `${id}-caps` : undefined}
                placeholder="Sua senha" className={`${CAMPO} pr-12`} />
              <button type="button" onClick={() => setVerSenha(v => !v)} aria-pressed={verSenha}
                aria-label={verSenha ? 'Ocultar senha' : 'Mostrar senha'} title={verSenha ? 'Ocultar senha' : 'Mostrar senha'}
                className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white">
                {verSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {caps && (
              <p id={`${id}-caps`} className="mt-1.5 flex items-center gap-1.5 text-[12px] font-medium text-accent-300">
                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /> Caps Lock está ligado
              </p>
            )}
          </Motion.div>

          <Motion.div {...item}>
            <label className="group flex w-fit cursor-pointer items-center gap-2.5">
              <input type="checkbox" checked={lembrar} onChange={(e) => setLembrar(e.target.checked)}
                className="h-4 w-4 rounded border-white/20 bg-white/5 accent-[#10766e]" />
              <span className="text-[13.5px] text-slate-300 transition-colors group-hover:text-white">Lembrar meu e-mail</span>
            </label>
          </Motion.div>

          <Motion.div {...item}>
            <button type="submit" disabled={loading}
              className="group relative flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-primary-600 text-sm font-semibold text-white shadow-[0_10px_30px_-10px_rgba(16,118,110,0.9),inset_0_1px_0_rgba(255,255,255,0.25)] transition-all hover:bg-primary-500 focus:outline-none focus-visible:ring-4 focus-visible:ring-primary-400/40 active:scale-[0.99] disabled:cursor-wait disabled:opacity-80">
              {/* brilho que atravessa o botão ao passar o mouse */}
              <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -skew-x-12 bg-white/20 opacity-0 blur-md transition-all duration-700 group-hover:left-full group-hover:opacity-100" />
              {loading ? (
                <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Entrando…</>
              ) : (
                <>Entrar <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" /></>
              )}
            </button>
          </Motion.div>
        </form>

        <Motion.div {...item} className="mt-8 border-t border-white/10 pt-5 text-center">
          <p className="text-sm text-slate-400">
            {cfg.outro.pergunta}{' '}
            <Link to={cfg.outro.href} className="font-medium text-primary-300 transition-colors hover:text-primary-200">{cfg.outro.rotulo}</Link>
          </p>
        </Motion.div>
      </Motion.div>

      {/* Rodapé de confiança */}
      <div className="mx-auto mt-6 flex w-full max-w-sm flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11.5px] text-slate-500">
        <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-primary-400" aria-hidden="true" /> Conexão segura</span>
        <span aria-hidden="true">·</span>
        <Link to="/politica-privacidade" className="transition-colors hover:text-slate-300">Privacidade</Link>
        {VERSAO_ATUAL && (<><span aria-hidden="true">·</span><span className="tabular-nums">v{VERSAO_ATUAL}</span></>)}
      </div>
    </div>
  );

  return (
    <div className="relative flex min-h-[100dvh] overflow-hidden bg-[#060b11] text-slate-100 antialiased selection:bg-primary-500/40 selection:text-white">
      {/* Fundo: auroras na cor da marca + um toque do amarelo */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-48 left-1/2 h-[620px] w-[1100px] -translate-x-1/2 rounded-full bg-primary-600/25 blur-[150px]" />
        <div className="absolute bottom-[-18%] left-[-10%] h-[460px] w-[620px] rounded-full bg-primary-500/15 blur-[140px]" />
        <div className="absolute right-[-8%] top-[38%] h-[300px] w-[420px] rounded-full bg-accent-400/[0.07] blur-[130px]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(6,11,17,0.55)_70%,#060b11_100%)]" />
      </div>

      <Link to="/"
        className="absolute left-5 top-5 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[12px] font-medium text-slate-300 backdrop-blur transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Voltar ao site
      </Link>

      {cfg.vitrine === 'esquerda' && <Vitrine cfg={cfg} semMovimento={semMovimento} />}
      {formulario}
      {cfg.vitrine === 'direita' && <Vitrine cfg={cfg} semMovimento={semMovimento} />}

      <AnimatePresence>
        {resetAberto && <ModalEsqueceuSenha cfg={cfg} emailInicial={email} onFechar={() => setResetAberto(false)} />}
      </AnimatePresence>
    </div>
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

// ─── Esqueceu a senha ───────────────────────────────────────────
function ModalEsqueceuSenha({ cfg, emailInicial = '', onFechar }) {
  const [emailReset, setEmailReset] = useState(emailInicial);
  const [loading, setLoading] = useState(false);
  const [resposta, setResposta] = useState(null); // null = ainda não enviou
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onFechar(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onFechar]);

  const submit = async (e) => {
    e.preventDefault();
    setErro('');
    setLoading(true);
    try {
      setResposta((await authResetService.solicitarReset(emailReset)) || {});
    } catch (err) {
      setErro(err.message || 'Falha ao processar solicitação.');
    } finally {
      setLoading(false);
    }
  };

  const copiarLink = async () => {
    if (!resposta?.link) return;
    try {
      await navigator.clipboard.writeText(resposta.link);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1800);
    } catch { /* sem permissão de área de transferência */ }
  };

  return (
    <Motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur" onClick={onFechar}>
      <Motion.div role="dialog" aria-modal="true" aria-label="Recuperar acesso"
        initial={{ opacity: 0, y: 20, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 20, scale: 0.98 }}
        transition={{ duration: 0.2 }} onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0c1620] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-primary-400/30 bg-primary-500/20">
              <Mail className="h-4 w-4 text-primary-300" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">Recuperar acesso</h3>
              <p className="text-[11px] text-slate-400">Informe seu e-mail cadastrado</p>
            </div>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {resposta ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2 rounded-xl border border-primary-400/30 bg-primary-500/10 p-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary-300" aria-hidden="true" />
                <div className="text-[12.5px] leading-relaxed text-primary-100">
                  {resposta.link
                    ? 'Se este e-mail estiver cadastrado, geramos um link de redefinição (validade de 1 hora).'
                    : 'Se este e-mail estiver cadastrado, enviamos um link de redefinição para o seu e-mail (validade de 1 hora). Verifique também a caixa de spam.'}
                </div>
              </div>

              {resposta.ok && resposta.link && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Link de redefinição</p>
                  <div className="rounded-lg border border-white/10 bg-white/[0.04] p-2.5">
                    <p className="break-all font-mono text-[10.5px] text-slate-400">{resposta.link}</p>
                  </div>
                  <button type="button" onClick={copiarLink}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-primary-400/30 bg-primary-500/10 px-3 py-2 text-[12px] font-medium text-primary-200 transition-colors hover:bg-primary-500/20">
                    {copiado ? <><CheckCircle2 className="h-3.5 w-3.5" /> Link copiado</> : <><Copy className="h-3.5 w-3.5" /> Copiar link</>}
                  </button>
                  <p className="text-[10.5px] leading-relaxed text-accent-300/80">{cfg.reset.semEnvio}</p>
                </div>
              )}

              <button type="button" onClick={onFechar}
                className="h-10 w-full rounded-lg border border-white/10 bg-white/5 text-sm font-medium text-slate-200 transition-colors hover:bg-white/10">
                Fechar
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {erro && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-rose-300" aria-hidden="true" />
                  <p className="text-xs text-rose-200">{erro}</p>
                </div>
              )}
              <div>
                <label className={ROTULO}>E-mail
                  <span className="relative mt-1.5 block">
                    <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                    <input type="email" required autoFocus autoComplete="username" value={emailReset}
                      onChange={(e) => setEmailReset(e.target.value)} placeholder="seu@email.com"
                      className={`${CAMPO} pr-4 font-normal normal-case tracking-normal`} />
                  </span>
                </label>
              </div>
              <p className="text-[10.5px] leading-relaxed text-slate-400">{cfg.reset.explicacao}</p>
              <div className="flex gap-2">
                <button type="button" onClick={onFechar}
                  className="h-10 flex-1 rounded-lg border border-white/10 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5">
                  Cancelar
                </button>
                <button type="submit" disabled={loading}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary-600 text-sm font-semibold text-white transition-colors hover:bg-primary-500 disabled:opacity-70">
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Enviar'}
                </button>
              </div>
            </form>
          )}
        </div>
      </Motion.div>
    </Motion.div>
  );
}
