// Aviso de notificação nova na tela (computador): cartões embaixo, no centro.
// Clicar abre a notificação; o X só tira da tela (continua não lida no sino).
// Some sozinho, mas espera com o mouse/foco em cima e com a aba em segundo plano.
// Mostra as 3 mais recentes; o resto vira "Mais N no sino".
// `esperar` (Resumo de ontem aberto): guarda os avisos e só mostra — e conta o tempo — depois.
// Com outra barra embaixo (`data-barra-inferior`), sobe para não cobrir — ver
// `.avisos-notificacao` no index.css.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import VidroLiquido from './VidroLiquido';
import { COR_TIPO, origemDe } from '../../lib/notificacoesVisual';

const DURACAO_MS = 10_000;
const MAX_VISIVEIS = 3;

function useAbaVisivel() {
  const [visivel, setVisivel] = useState(() => document.visibilityState === 'visible');
  useEffect(() => {
    const ao = () => setVisivel(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', ao);
    return () => document.removeEventListener('visibilitychange', ao);
  }, []);
  return visivel;
}

export default function AvisosNotificacao({ avisos, esperar = false, onAbrir, onFechar, onVerTodas }) {
  const abaVisivel = useAbaVisivel();
  const visiveis = esperar ? [] : avisos.slice(-MAX_VISIVEIS);
  const ocultos = esperar ? 0 : avisos.length - visiveis.length;
  // No <body>: dentro do cabeçalho (sticky) ficaria preso na camada dele
  return createPortal(
    <div role="status" aria-live="polite" className="avisos-notificacao no-print pointer-events-none fixed left-1/2 z-[70] flex w-[calc(100%-3rem)] max-w-md -translate-x-1/2 flex-col gap-2">
      {ocultos > 0 && (
        <button type="button" onClick={onVerTodas}
          className="pointer-events-auto mx-auto rounded-full border border-gray-200 bg-white px-3 py-1 text-[12px] font-semibold text-blue-700 shadow-sm hover:bg-gray-50">
          Mais {ocultos} no sino
        </button>
      )}
      {visiveis.map(n => (
        <Aviso key={n.id} n={n} contando={abaVisivel} onAbrir={onAbrir} onFechar={onFechar} />
      ))}
    </div>,
    document.body,
  );
}

function Aviso({ n, contando, onAbrir, onFechar }) {
  const [parado, setParado] = useState(false);
  const fecharRef = useRef(onFechar);
  useEffect(() => { fecharRef.current = onFechar; });
  useEffect(() => {
    if (parado || !contando) return undefined;
    const t = setTimeout(() => fecharRef.current(n.id), DURACAO_MS);
    return () => clearTimeout(t);
  }, [parado, contando, n.id]);

  const cor = COR_TIPO[n.tipo] || COR_TIPO.info;
  const Icone = cor.Icon;
  return (
    <VidroLiquido raio={18} className="vidro-entra pointer-events-auto"
      onMouseEnter={() => setParado(true)} onMouseLeave={() => setParado(false)}
      onFocus={() => setParado(true)} onBlur={() => setParado(false)}>
      <div className="relative z-[2] flex items-start gap-1 p-1.5">
        <button type="button" onClick={() => onAbrir(n)}
          className="vidro-fechar flex min-w-0 flex-1 items-start gap-3 rounded-xl p-2 text-left">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${cor.bg}`}>
            <Icone className={`h-[18px] w-[18px] ${cor.color}`} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="vidro-texto-2 block text-[11px] font-medium">{origemDe(n).label}</span>
            <span className="text-[14px] font-semibold leading-snug text-[color:var(--vidro-texto)] line-clamp-2">{n.titulo}</span>
            {n.mensagem && <span className="vidro-texto-2 mt-0.5 text-[12.5px] leading-snug line-clamp-2">{n.mensagem}</span>}
          </span>
        </button>
        <button type="button" onClick={() => onFechar(n.id)} aria-label="Dispensar aviso"
          className="vidro-fechar flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </VidroLiquido>
  );
}
