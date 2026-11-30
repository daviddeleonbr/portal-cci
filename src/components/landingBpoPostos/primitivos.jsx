// Peças compartilhadas da landing BPO Postos: botões de conversão, rótulos,
// "janela" de interface financeira (PainelUI). Hooks/formatadores: util.js.

import { linkWhats, track, useNumeroWhats } from './contato';

// ─── Ícones próprios (traço fino, sem banco de ícones) ───────────────────
export function IconeWhats({ className = 'h-5 w-5' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.9-4.45 9.9-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm0 1.67c2.2 0 4.27.86 5.82 2.42a8.2 8.2 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.24 8.23-1.48 0-2.93-.4-4.19-1.15l-.3-.17-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.25 8.25-8.25Zm-3.5 4.4c-.17 0-.44.06-.67.31-.23.25-.87.85-.87 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.24 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.06-.1-.23-.16-.48-.29-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.16.25-.64.8-.78.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.5.11-.11.25-.29.37-.43.13-.14.17-.25.25-.41.08-.17.04-.31-.02-.43-.06-.13-.56-1.35-.77-1.84-.2-.49-.4-.42-.56-.43l-.46-.01Z" />
    </svg>
  );
}

export function IconeSeta({ className = 'h-4 w-4' }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8h10M9 4l4 4-4 4" />
    </svg>
  );
}

export function IconeCheck({ className = 'h-3.5 w-3.5' }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  );
}

export function IconeAlerta({ className = 'h-3.5 w-3.5' }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 2.5l6 10.5H2L8 2.5zM8 6.5v3M8 11.2v.1" />
    </svg>
  );
}

// ─── Layout ──────────────────────────────────────────────────────────────
export function Container({ className = '', children }) {
  return <div className={`mx-auto w-full max-w-[1200px] px-5 sm:px-8 ${className}`}>{children}</div>;
}

// Rótulo de seção: traço amarelo + texto mono em caixa alta.
export function Rotulo({ children, escuro = false, className = '' }) {
  return (
    <p className={`flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.18em] ${escuro ? 'text-[#F7F7F7]/60' : 'text-[#22262B]/60'} ${className}`}>
      <span className="h-px w-8 bg-[#FCB61A]" aria-hidden="true" />
      {children}
    </p>
  );
}

// Aviso de que os números das interfaces são demonstrativos.
export function Ilustrativo({ escuro = false, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] ${escuro ? 'text-[#F7F7F7]/45' : 'text-[#22262B]/45'} ${className}`}>
      <span className="h-1 w-1 rounded-full bg-[#FCB61A]" aria-hidden="true" />
      Valores ilustrativos
    </span>
  );
}

// ─── Botões de conversão ─────────────────────────────────────────────────
const BASE_BOTAO = 'group inline-flex items-center justify-center gap-2.5 rounded-full text-left font-semibold leading-tight sm:whitespace-nowrap transition-[transform,background-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98]';
const TAMANHOS = {
  md: 'min-h-12 px-5 py-2.5 text-[15px] sm:px-6',
  lg: 'min-h-14 px-5 py-3 text-[15px] sm:px-7 sm:text-base',
  sm: 'h-10 px-4 text-sm',
};
const VARIANTES = {
  // Amarelo = ação principal (regra da paleta).
  primario: 'bg-[#FCB61A] text-[#0D1117] hover:bg-[#ffc640] shadow-[0_10px_30px_-12px_rgba(252,182,26,0.7)] focus-visible:ring-[#FCB61A] focus-visible:ring-offset-transparent',
  petroleo: 'bg-[#0E766D] text-[#F7F7F7] hover:bg-[#0c655d] focus-visible:ring-[#0E766D] focus-visible:ring-offset-transparent',
  contornoClaro: 'border border-[#0D1117]/15 text-[#0D1117] hover:border-[#0D1117]/40 focus-visible:ring-[#0E766D] focus-visible:ring-offset-transparent',
  contornoEscuro: 'border border-[#F7F7F7]/20 text-[#F7F7F7] hover:border-[#F7F7F7]/50 focus-visible:ring-[#FCB61A] focus-visible:ring-offset-transparent',
};

// CTA que abre o WhatsApp com a mensagem do contexto (origem vai pro analytics).
export function BotaoWhats({ mensagem, origem, children, variante = 'primario', tamanho = 'md', icone = true, className = '' }) {
  const numero = useNumeroWhats();
  return (
    <a
      href={linkWhats(numero, mensagem)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => track('whatsapp_click', { origem })}
      className={`${BASE_BOTAO} ${TAMANHOS[tamanho]} ${VARIANTES[variante]} ${className}`}
    >
      {icone && <IconeWhats className="h-[18px] w-[18px] shrink-0" />}
      <span>{children}</span>
      <IconeSeta className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" />
    </a>
  );
}

export function LinkAncora({ href, children, variante = 'contornoClaro', tamanho = 'md', className = '' }) {
  return (
    <a href={href} className={`${BASE_BOTAO} ${TAMANHOS[tamanho]} ${VARIANTES[variante]} ${className}`}>
      {children}
    </a>
  );
}

// ─── "Janela" de interface financeira ────────────────────────────────────
// Base visual de todas as composições (hero, pilares, vídeo, CTA final).
export function PainelUI({ titulo, sub, status, escuro = false, className = '', children }) {
  return (
    <div
      className={`overflow-hidden rounded-2xl border ${escuro
        ? 'border-[#F7F7F7]/10 bg-[#161B22] text-[#F7F7F7] shadow-[0_30px_60px_-30px_rgba(0,0,0,0.8)]'
        : 'border-[#0D1117]/[0.08] bg-[#FFFFFF] text-[#0D1117] shadow-[0_24px_50px_-28px_rgba(13,17,23,0.35)]'} ${className}`}
    >
      <div className={`flex items-center justify-between gap-2 border-b px-3.5 py-2.5 ${escuro ? 'border-[#F7F7F7]/[0.08]' : 'border-[#0D1117]/[0.07]'}`}>
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-semibold leading-tight">{titulo}</p>
          {sub && <p className={`truncate font-mono text-[10px] leading-tight ${escuro ? 'text-[#F7F7F7]/45' : 'text-[#22262B]/50'}`}>{sub}</p>}
        </div>
        {status}
      </div>
      {children}
    </div>
  );
}

// Selo de estado de uma janela: neutro (aguardando) | ok | alerta.
export function Selo({ tipo = 'neutro', children, escuro = false }) {
  const estilos = {
    neutro: escuro ? 'bg-[#F7F7F7]/[0.07] text-[#F7F7F7]/55' : 'bg-[#0D1117]/[0.05] text-[#22262B]/60',
    ok: 'bg-[#0E766D] text-[#F7F7F7]',
    alerta: 'bg-[#FCB61A] text-[#0D1117]',
  };
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-1 text-[10px] font-semibold leading-none ${estilos[tipo]}`}>
      {tipo === 'ok' && <IconeCheck className="h-3 w-3" />}
      {tipo === 'alerta' && <IconeAlerta className="h-3 w-3" />}
      {children}
    </span>
  );
}
