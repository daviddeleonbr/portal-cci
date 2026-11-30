// CONVERSÃO: dúvidas (acordeão) + formulário de diagnóstico, CTA final,
// barra de navegação, rodapé e WhatsApp sempre à mão (barra fixa no celular,
// botão flutuante do tablet pra cima).

import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion';
import { MENSAGENS } from './config';
import { linkWhats, track, useNumeroWhats } from './contato';
import { useMedia } from './util';
import { BotaoWhats, Container, IconeCheck, IconeSeta, IconeWhats, Rotulo } from './primitivos';
import { PalcoConferencia } from './Hero';

const SUAVE = [0.22, 1, 0.36, 1];

// ─── Dúvidas ─────────────────────────────────────────────────────────────
// TEXTOS PARA VALIDAÇÃO COMERCIAL. As respostas abaixo são deliberadamente
// conservadoras: não citam integração específica, prazo, SLA nem funcionalidade
// que ainda não foi confirmada. Ajustar com o comercial antes de divulgar.
const DUVIDAS = [
  {
    p: 'Vou precisar contratar ou demitir alguém?',
    r: 'A contratação do BPO não exige nenhuma das duas coisas. A CCI assume as rotinas contratadas; como a sua equipe fica organizada a partir daí é uma decisão sua. No diagnóstico inicial conversamos sobre como fica a divisão de tarefas.',
  },
  {
    p: 'Como funciona a integração com meu sistema?',
    r: 'Depende do sistema que o seu posto utiliza e de como as informações ficam disponíveis nele. Esse levantamento faz parte do diagnóstico inicial, antes de qualquer compromisso.',
  },
  {
    p: 'A CCI consegue atender mais de uma unidade?',
    r: 'O serviço também foi pensado para grupos que precisam padronizar o processo entre as unidades. A forma de atender cada uma é definida no diagnóstico, de acordo com a estrutura da rede.',
  },
  {
    p: 'Como são enviados os documentos e informações?',
    r: 'O canal e a rotina de envio são combinados na etapa de configuração dos processos, levando em conta o que o seu posto já usa hoje.',
  },
  {
    p: 'Como funciona a conferência das movimentações?',
    r: 'A equipe confere os fechamentos e compara as movimentações com os registros correspondentes, seguindo um processo padronizado. O que bate é organizado; o que não bate é apontado como divergência ou pendência.',
  },
  {
    p: 'Como funciona o atendimento quando surge uma divergência?',
    r: 'A divergência é identificada, registrada e levada até você ou até quem você indicar. O canal e a forma desse retorno são alinhados na configuração do serviço.',
  },
  {
    p: 'O que preciso disponibilizar para iniciar?',
    r: 'Em linhas gerais, as informações e os acessos necessários para executar as rotinas contratadas. A lista exata depende da sua operação e é fechada com você no diagnóstico.',
  },
];

function Pergunta({ d, aberta, alternar }) {
  const id = useId();
  return (
    <li className="border-b border-[#0D1117]/10">
      <h3>
        <button
          type="button"
          onClick={alternar}
          aria-expanded={aberta}
          aria-controls={`${id}-r`}
          id={`${id}-p`}
          className="flex w-full items-center justify-between gap-5 py-[1.125rem] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E766D] sm:py-6"
        >
          <span className={`font-display text-[1.04rem] font-semibold leading-snug tracking-[-0.015em] transition-colors sm:text-[1.25rem] ${aberta ? 'text-[#0E766D]' : 'text-[#0D1117]'}`}>{d.p}</span>
          <span className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full border transition-colors duration-300 ${aberta ? 'border-[#0E766D] bg-[#0E766D] text-[#F7F7F7]' : 'border-[#0D1117]/20 text-[#0D1117]'}`} aria-hidden="true">
            <span className="absolute h-px w-3 bg-current" />
            <span className={`absolute h-3 w-px bg-current transition-transform duration-300 ${aberta ? 'scale-y-0' : ''}`} />
          </span>
        </button>
      </h3>
      <AnimatePresence initial={false}>
        {aberta && (
          <motion.div
            id={`${id}-r`} role="region" aria-labelledby={`${id}-p`}
            initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.35, ease: SUAVE }}
            className="overflow-hidden"
          >
            <p className="max-w-2xl pb-6 text-[1.02rem] leading-relaxed text-[#22262B]/75">{d.r}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

// ─── Formulário de diagnóstico ───────────────────────────────────────────
// Sem backend e sem cadastro: monta a mensagem e abre o WhatsApp da CCI já
// preenchido. Nada é gravado aqui (nem enviado pro analytics).
const UNIDADES = ['1 unidade', '2 a 3 unidades', '4 a 10 unidades', 'Mais de 10 unidades'];
const INTERESSES = ['Fechamento de caixas', 'Conciliação de extratos', 'LMC', 'As três rotinas'];

function mascaraFone(v) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

const CAMPO = 'h-12 w-full rounded-xl border border-[#F7F7F7]/15 bg-[#F7F7F7]/[0.06] px-3.5 text-[15px] text-[#F7F7F7] placeholder:text-[#F7F7F7]/35 transition-colors focus:border-[#FCB61A] focus:outline-none focus:ring-2 focus:ring-[#FCB61A]/30 aria-[invalid=true]:border-[#FCB61A]';
const ROTULO_CAMPO = 'mb-1.5 block text-[12.5px] font-medium text-[#F7F7F7]/70';

function Formulario() {
  const numero = useNumeroWhats();
  const uid = useId();
  const [f, setF] = useState({ nome: '', empresa: '', unidades: UNIDADES[0], whatsapp: '', interesse: INTERESSES[3] });
  const [erros, setErros] = useState({});
  const [enviado, setEnviado] = useState(false);
  const set = (k) => (e) => setF(a => ({ ...a, [k]: k === 'whatsapp' ? mascaraFone(e.target.value) : e.target.value }));

  const enviar = (e) => {
    e.preventDefault();
    const er = {};
    if (f.nome.trim().length < 2) er.nome = 'Informe o seu nome.';
    if (f.empresa.trim().length < 2) er.empresa = 'Informe o nome do posto ou da empresa.';
    if (f.whatsapp.replace(/\D/g, '').length < 10) er.whatsapp = 'Informe um WhatsApp com DDD.';
    setErros(er);
    if (Object.keys(er).length) {
      document.getElementById(`${uid}-${Object.keys(er)[0]}`)?.focus();
      return;
    }
    const msg = [
      'Olá! Quero solicitar um diagnóstico do BPO da CCI (fechamento de caixas, conciliação de extratos e LMC).',
      '',
      `Nome: ${f.nome.trim()}`,
      `Posto/empresa: ${f.empresa.trim()}`,
      `Unidades: ${f.unidades}`,
      `WhatsApp: ${f.whatsapp}`,
      `Principal interesse: ${f.interesse}`,
    ].join('\n');
    track('form_submit', { unidades: f.unidades, interesse: f.interesse });
    window.open(linkWhats(numero, msg), '_blank', 'noopener,noreferrer');
    setEnviado(true);
  };

  const erro = (k) => erros[k] && <p id={`${uid}-${k}-erro`} className="mt-1.5 text-[12px] text-[#FCB61A]">{erros[k]}</p>;
  const aria = (k) => ({ id: `${uid}-${k}`, 'aria-invalid': !!erros[k], 'aria-describedby': erros[k] ? `${uid}-${k}-erro` : undefined });

  return (
    <div id="diagnostico" className="scroll-mt-20 rounded-[24px] bg-[#0D1117] p-5 text-[#F7F7F7] sm:rounded-[28px] sm:p-8">
      <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#FCB61A]">Diagnóstico comercial</p>
      <h3 className="font-display mt-3 text-[1.5rem] font-semibold leading-tight tracking-[-0.02em] sm:text-[1.75rem]">Prefere que a gente entenda o seu posto primeiro?</h3>
      <p className="mt-2 text-[0.95rem] leading-relaxed text-[#F7F7F7]/65">Cinco campos. Sem cadastro, sem criar conta.</p>

      <form onSubmit={enviar} noValidate className="mt-6 space-y-4">
        <div>
          <label htmlFor={`${uid}-nome`} className={ROTULO_CAMPO}>Nome</label>
          <input {...aria('nome')} type="text" autoComplete="name" value={f.nome} onChange={set('nome')} className={CAMPO} placeholder="Seu nome" />
          {erro('nome')}
        </div>
        <div>
          <label htmlFor={`${uid}-empresa`} className={ROTULO_CAMPO}>Nome do posto ou empresa</label>
          <input {...aria('empresa')} type="text" autoComplete="organization" value={f.empresa} onChange={set('empresa')} className={CAMPO} placeholder="Ex.: Posto Avenida" />
          {erro('empresa')}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${uid}-unidades`} className={ROTULO_CAMPO}>Quantidade de unidades</label>
            <select id={`${uid}-unidades`} value={f.unidades} onChange={set('unidades')} style={{ colorScheme: 'dark' }} className={`${CAMPO} [&>option]:bg-[#161B22] [&>option]:text-[#F7F7F7]`}>
              {UNIDADES.map(u => <option key={u}>{u}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${uid}-whatsapp`} className={ROTULO_CAMPO}>WhatsApp</label>
            <input {...aria('whatsapp')} type="tel" inputMode="tel" autoComplete="tel-national" value={f.whatsapp} onChange={set('whatsapp')} className={CAMPO} placeholder="(00) 00000-0000" />
            {erro('whatsapp')}
          </div>
        </div>
        <div>
          <label htmlFor={`${uid}-interesse`} className={ROTULO_CAMPO}>Principal interesse</label>
          <select id={`${uid}-interesse`} value={f.interesse} onChange={set('interesse')} style={{ colorScheme: 'dark' }} className={`${CAMPO} [&>option]:bg-[#161B22] [&>option]:text-[#F7F7F7]`}>
            {INTERESSES.map(u => <option key={u}>{u}</option>)}
          </select>
        </div>

        <button type="submit" className="group flex h-14 w-full items-center justify-center gap-2.5 rounded-full bg-[#FCB61A] text-base font-semibold text-[#0D1117] transition-colors hover:bg-[#ffc640] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7F7F7] active:scale-[0.99]">
          <IconeWhats className="h-[18px] w-[18px]" />
          Solicitar diagnóstico
          <IconeSeta className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </button>

        <p className="text-[12px] leading-relaxed text-[#F7F7F7]/50" role="status">
          {enviado
            ? 'Abrimos o WhatsApp com a sua solicitação pronta — é só enviar a mensagem.'
            : <>Ao enviar, abrimos o WhatsApp da CCI com esses dados já preenchidos. Nada fica salvo nesta página. <Link to="/politica-privacidade" className="underline underline-offset-2 hover:text-[#F7F7F7]">Política de privacidade</Link>.</>}
        </p>
      </form>
    </div>
  );
}

export function Duvidas() {
  // Desktop abre a 1ª; no celular todas começam fechadas (a lista cabe na tela e
  // a pessoa abre só a que interessa).
  const [aberta, setAberta] = useState(() => (window.matchMedia('(min-width: 1024px)').matches ? 0 : -1));
  return (
    <section id="duvidas" className="scroll-mt-16 bg-[#FFFFFF] py-16 sm:py-28">
      <Container className="grid gap-10 sm:gap-14 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-16">
        <div>
          <Rotulo>Antes de decidir</Rotulo>
          <h2 className="font-display mt-5 text-[2rem] font-bold leading-[1.08] tracking-[-0.03em] text-[#0D1117] sm:text-[2.6rem] lg:text-[2.9rem]">
            As perguntas que todo dono de posto faz antes de terceirizar.
          </h2>
          <ul className="mt-7 border-t border-[#0D1117]/10 sm:mt-10">
            {DUVIDAS.map((d, i) => (
              <Pergunta key={d.p} d={d} aberta={aberta === i} alternar={() => { setAberta(a => (a === i ? -1 : i)); track('faq_abrir', { pergunta: i + 1 }); }} />
            ))}
          </ul>
        </div>
        <div className="lg:sticky lg:top-24 lg:self-start">
          <Formulario />
        </div>
      </Container>
    </section>
  );
}

// ─── CTA final ───────────────────────────────────────────────────────────
// Retoma a cena do Hero: as três janelas chegam soltas e fecham conferidas.
export function CtaFinal() {
  const reduzido = !!useReducedMotion();
  const desktop = useMedia('(min-width: 1024px)');
  const ref = useRef(null);
  const visivel = useInView(ref, { amount: 0.4, once: true });
  const [fase, setFase] = useState(() => (reduzido ? 3 : 0));
  useEffect(() => {
    if (!visivel || reduzido) return undefined;
    const ts = [setTimeout(() => setFase(1), 300), setTimeout(() => setFase(2), 1300), setTimeout(() => setFase(3), 2900)];
    return () => ts.forEach(clearTimeout);
  }, [visivel, reduzido]);

  return (
    <section ref={ref} id="cta-final" className="relative overflow-hidden bg-[#0E766D] py-16 sm:py-28">
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{ backgroundImage: 'linear-gradient(rgba(247,247,247,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(247,247,247,0.06) 1px, transparent 1px)', backgroundSize: '56px 56px' }}
        aria-hidden="true"
      />
      <Container className="relative grid items-center gap-9 sm:gap-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14">
        <div>
          <h2 className="font-display text-[2.2rem] font-bold leading-[1.04] tracking-[-0.035em] text-[#F7F7F7] sm:text-[3rem] lg:text-[3.5rem]">
            Enquanto você administra seu posto, quem está cuidando dessas rotinas?
          </h2>
          <p className="mt-6 max-w-xl text-[1.05rem] leading-relaxed text-[#F7F7F7]/80 sm:text-lg">
            Conheça como a CCI pode assumir o fechamento de caixas, a conciliação de extratos e o LMC da sua operação.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <BotaoWhats mensagem={MENSAGENS.padrao} origem="cta_final" tamanho="lg" className="w-full sm:w-auto">Falar com um especialista da CCI</BotaoWhats>
            <a href="#diagnostico" className="inline-flex h-12 items-center sm:h-14 justify-center rounded-full px-5 text-[15px] font-semibold text-[#F7F7F7] underline decoration-[#F7F7F7]/40 underline-offset-4 hover:decoration-[#FCB61A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FCB61A]">
              Prefiro preencher o formulário
            </a>
          </div>
        </div>

        {desktop ? (
          <PalcoConferencia fase={fase} mobile={false} corFio="#F7F7F7" />
        ) : (
          <ul className="grid gap-2">
            {['Caixa conferido', 'Extrato conciliado', 'LMC organizado'].map((s, i) => (
              <motion.li
                key={s}
                initial={{ opacity: 0, x: -14 }}
                animate={visivel ? { opacity: 1, x: 0 } : {}}
                transition={{ duration: 0.5, delay: 0.2 + i * 0.15, ease: SUAVE }}
                className="flex items-center gap-3 rounded-2xl bg-[#F7F7F7] px-4 py-3.5 text-[15px] font-semibold text-[#0D1117]"
              >
                <span className="grid h-6 w-6 place-items-center rounded-full bg-[#0E766D] text-[#F7F7F7]"><IconeCheck className="h-3.5 w-3.5" /></span>
                {s}
              </motion.li>
            ))}
          </ul>
        )}
      </Container>
    </section>
  );
}

// ─── Navegação ───────────────────────────────────────────────────────────
const LINKS = [['#video', 'Vídeo'], ['#problema', 'O problema'], ['#servicos', 'Serviços'], ['#como-funciona', 'Como funciona'], ['#duvidas', 'Dúvidas']];

export function Navegacao() {
  const [rolou, setRolou] = useState(false);
  // Celular: a barra se recolhe ao rolar pra baixo (devolve a tela pro conteúdo)
  // e volta ao rolar pra cima. O CTA continua à mão na barra de baixo (BarraMobile).
  const [recolhida, setRecolhida] = useState(false);
  useEffect(() => {
    let ultimo = window.scrollY;
    const on = () => {
      const y = window.scrollY;
      setRolou(y > 12);
      if (Math.abs(y - ultimo) > 6) {
        setRecolhida(y > ultimo && y > 320);
        ultimo = y;
      }
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return (
    <header className={`fixed inset-x-0 top-0 z-50 transition-[background-color,border-color,transform] duration-300 ${recolhida ? 'max-lg:not-focus-within:-translate-y-full' : ''} ${rolou ? 'border-b border-[#0D1117]/[0.08] bg-[#F7F7F7]/90 backdrop-blur-md' : 'border-b border-transparent'}`}>
      <Container className="flex h-14 items-center justify-between gap-4 sm:h-16">
        <a href="#topo" className="flex min-h-11 shrink-0 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E766D]" aria-label="CCI Consultoria Inteligente — início da página">
          <img src="/logo-cci-landing.png" alt="CCI" width="88" height="31" className="h-[26px] w-auto sm:h-[30px]" />
        </a>
        <nav className="hidden items-center gap-7 lg:flex" aria-label="Seções da página">
          {LINKS.map(([h, t]) => (
            <a key={h} href={h} className="text-[13.5px] font-medium text-[#22262B]/75 transition-colors hover:text-[#0E766D] focus-visible:outline-none focus-visible:text-[#0E766D] focus-visible:underline">{t}</a>
          ))}
        </nav>
        <BotaoWhats mensagem={MENSAGENS.padrao} origem="nav" variante="petroleo" tamanho="sm" icone={false}>
          <span className="sm:hidden">Falar com a CCI</span>
          <span className="hidden sm:inline">Quero conhecer o BPO da CCI</span>
        </BotaoWhats>
      </Container>
    </header>
  );
}

// ─── CTA fixo (celular) ──────────────────────────────────────────────────
// Botão de largura total na zona do polegar, no lugar do botão redondo flutuante
// (que cobria texto no canto). Entra depois do hero e sai de cena quando o CTA
// do vídeo, o formulário, o CTA final ou o rodapé estão na tela — lá já existe
// um botão.
export function BarraMobile() {
  const [passouHero, setPassouHero] = useState(false);
  const [coberta, setCoberta] = useState(false);
  useEffect(() => {
    const on = () => setPassouHero(window.scrollY > window.innerHeight * 0.75);
    on();
    window.addEventListener('scroll', on, { passive: true });
    const naTela = new Set();
    const io = new IntersectionObserver((entradas) => {
      entradas.forEach((e) => { if (e.isIntersecting) naTela.add(e.target); else naTela.delete(e.target); });
      setCoberta(naTela.size > 0);
    }, { rootMargin: '0px 0px -72px 0px' });
    ['video-cta', 'diagnostico', 'cta-final', 'rodape'].forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
    return () => { window.removeEventListener('scroll', on); io.disconnect(); };
  }, []);

  return (
    <AnimatePresence>
      {passouHero && !coberta && (
        <motion.div
          initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
          transition={{ duration: 0.3, ease: SUAVE }}
          style={{ paddingBottom: 'calc(0.625rem + env(safe-area-inset-bottom, 0px))' }}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-[#0D1117]/10 bg-[#F7F7F7]/95 px-4 pt-2.5 backdrop-blur-md sm:hidden"
        >
          <BotaoWhats mensagem={MENSAGENS.padrao} origem="barra_mobile" className="w-full">Falar com um especialista</BotaoWhats>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── Rodapé ──────────────────────────────────────────────────────────────
export function Rodape() {
  return (
    <footer id="rodape" className="bg-[#0D1117] py-12">
      <Container className="flex flex-col gap-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 531 533" className="h-8 w-8" aria-hidden="true">
              <polygon points="0,37 218,37 218,250" fill="#FCB61A" />
              <polygon points="222,0 531,0 531,308" fill="#0E766D" />
              <polygon points="194,273 458,273 458,532" fill="#0E766D" />
            </svg>
            <p className="font-display text-lg font-semibold text-[#F7F7F7]">CCI Consultoria Inteligente</p>
          </div>
          <p className="mt-4 max-w-md text-[13px] leading-relaxed text-[#F7F7F7]/50">
            BPO de fechamento de caixas, conciliação de extratos bancários e LMC para postos de combustíveis. As telas e os valores exibidos nesta página são ilustrativos.
          </p>
        </div>
        <div className="flex flex-col gap-1 text-[13px] text-[#F7F7F7]/60 sm:items-end">
          <Link to="/politica-privacidade" className="inline-flex min-h-11 items-center underline-offset-4 hover:text-[#F7F7F7] hover:underline">Política de privacidade</Link>
          <p>© {new Date().getFullYear()} CCI Consultoria Inteligente</p>
        </div>
      </Container>
    </footer>
  );
}

// ─── WhatsApp flutuante (tablet e desktop; no celular quem faz esse papel é a BarraMobile) ───
export function WhatsFlutuante() {
  const numero = useNumeroWhats();
  const [visivel, setVisivel] = useState(false);
  useEffect(() => {
    const on = () => setVisivel(window.scrollY > window.innerHeight * 0.6);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return (
    <AnimatePresence>
      {visivel && (
        <motion.a
          href={linkWhats(numero, MENSAGENS.padrao)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => track('whatsapp_click', { origem: 'flutuante' })}
          initial={{ opacity: 0, y: 20, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 20, scale: 0.9 }}
          transition={{ duration: 0.3, ease: SUAVE }}
          style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}
          className="group fixed right-4 z-40 hidden h-14 items-center sm:flex gap-0 rounded-full bg-[#0E766D] pl-4 pr-4 text-[#F7F7F7] shadow-[0_16px_36px_-12px_rgba(13,17,23,0.6)] ring-2 ring-[#FCB61A] transition-[gap,padding] duration-300 hover:gap-2.5 hover:pr-5 focus-visible:gap-2.5 focus-visible:pr-5 focus-visible:outline-none focus-visible:ring-4 sm:right-6"
          aria-label="Falar com a CCI pelo WhatsApp"
        >
          <IconeWhats className="h-6 w-6" />
          <span className="max-w-0 overflow-hidden whitespace-nowrap text-sm font-semibold transition-[max-width] duration-300 group-hover:max-w-[180px] group-focus-visible:max-w-[180px]">Falar no WhatsApp</span>
        </motion.a>
      )}
    </AnimatePresence>
  );
}
