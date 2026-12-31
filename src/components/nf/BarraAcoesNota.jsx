// Barra fixa da nota (cliente): adicionar produto e enviar à CCI, sempre no mesmo
// lugar, para os botões não andarem conforme a lista cresce. Fica ACIMA da barra
// inferior do celular (h-16 + área segura do iPhone, visível abaixo de lg).
// Celular: largura toda, ícone sobre o nome; computador: à direita, em linha.

import { Briefcase, Loader2, PackagePlus, ScanLine, Send } from 'lucide-react';

const BOTAO = 'inline-flex h-12 min-w-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl text-[11px] font-semibold leading-tight transition-colors sm:h-10 sm:flex-row sm:gap-1.5 sm:px-3 sm:text-[13px] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600';

function Adicionar({ icone, cor, children, ...props }) {
  return (
    <button type="button" {...props} className={`${BOTAO} text-gray-700 hover:bg-gray-100 active:bg-gray-100 dark:text-gray-200 dark:hover:bg-white/[0.08] dark:active:bg-white/[0.08]`}>
      <span className={`shrink-0 [&>svg]:h-[18px] [&>svg]:w-[18px] sm:[&>svg]:h-4 sm:[&>svg]:w-4 ${cor}`} aria-hidden="true">{icone}</span> {children}
    </button>
  );
}

export default function BarraAcoesNota({ podeAdicionar, sistemaLabel, onEscanear, onUsoConsumo, onNovoProduto, onEnviar, enviando, podeEnviar }) {
  return (
    <div className="pointer-events-none sticky bottom-[calc(4rem+env(safe-area-inset-bottom)+0.5rem)] z-[46] flex justify-end lg:bottom-4">
      <div role="toolbar" aria-label="Ações da nota"
        className={`pointer-events-auto w-full gap-1 rounded-2xl border border-gray-200 bg-white p-1.5 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.3)] dark:border-white/10 dark:bg-slate-800 sm:flex sm:w-auto ${podeAdicionar ? 'grid grid-cols-[1fr_1.2fr_1.15fr_1.15fr]' : 'grid'}`}>
        {podeAdicionar && (
          <>
            <Adicionar icone={<ScanLine />} cor="text-blue-600 dark:text-blue-400" onClick={onEscanear}
              title={`Estoque (revenda): ler o código de barras ou buscar no catálogo do ${sistemaLabel}`}>Escanear</Adicionar>
            <Adicionar icone={<Briefcase />} cor="text-violet-600 dark:text-violet-400" onClick={onUsoConsumo}
              title="Item de uso e consumo da empresa (não vai pro estoque)">Uso e consumo</Adicionar>
            <Adicionar icone={<PackagePlus />} cor="text-amber-600 dark:text-amber-400" onClick={onNovoProduto}
              title={`Produto que ainda não está cadastrado no ${sistemaLabel}`}>Novo produto</Adicionar>
          </>
        )}
        <button type="button" onClick={onEnviar} disabled={enviando || !podeEnviar}
          title={podeEnviar ? 'Enviar a nota para a CCI' : 'Preencha os itens obrigatórios para enviar'}
          className={`${BOTAO} bg-blue-600 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500 dark:disabled:bg-white/10 dark:disabled:text-gray-400 sm:px-4`}>
          {enviando ? <Loader2 className="h-[18px] w-[18px] shrink-0 animate-spin sm:h-4 sm:w-4" /> : <Send className="h-[18px] w-[18px] shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />}
          Enviar à CCI
        </button>
      </div>
    </div>
  );
}
