// Barra fixa da nota (cliente): adicionar produto e enviar à CCI, sempre no mesmo
// lugar, para os botões não andarem conforme a lista cresce. Fica ACIMA da barra
// inferior do celular (h-16 + área segura do iPhone, visível abaixo de lg).
// Camada 20: abaixo do cabeçalho (30), do menu "Mais" (fundo 30, gaveta 40) e das janelas (50).
// Celular: painel de ponta a ponta, com os três botões de adicionar e o "Enviar à
// CCI" embaixo; tablet e computador: barra compacta à direita, em linha.

import { Briefcase, Loader2, PackagePlus, ScanLine, Send } from 'lucide-react';

const BOTAO = 'inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600';

function Adicionar({ icone, cor, children, ...props }) {
  return (
    <button type="button" {...props} className={`${BOTAO} text-gray-700 hover:bg-gray-100 active:bg-gray-100 dark:text-gray-200 dark:hover:bg-white/[0.08] dark:active:bg-white/[0.08]`}>
      <span className={`shrink-0 [&>svg]:h-4 [&>svg]:w-4 ${cor}`} aria-hidden="true">{icone}</span> {children}
    </button>
  );
}

function BlocoAdicionar({ icone, bloco, quadro, children, ...props }) {
  return (
    <button type="button" {...props} className={`flex h-[68px] min-w-0 flex-col items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl border text-xs font-semibold transition-transform active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${bloco}`}>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl [&>svg]:h-[18px] [&>svg]:w-[18px] ${quadro}`} aria-hidden="true">{icone}</span>
      {children}
    </button>
  );
}

// faltam: quantas pendências obrigatórias ainda impedem o envio.
export default function BarraAcoesNota({ podeAdicionar, sistemaLabel, onEscanear, onUsoConsumo, onNovoProduto, onEnviar, enviando, podeEnviar, faltam = 0 }) {
  return (
    <>
    {/* -mb-6: no fim da página encosta na barra inferior (o conteúdo tem 1,5rem de folga acima dela) */}
    <div role="toolbar" aria-label="Ações da nota"
      className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-4 -mb-6 rounded-t-3xl border-t border-gray-200 bg-white px-4 py-3 shadow-[0_-10px_28px_-10px_rgba(15,23,42,0.28)] dark:border-white/10 dark:bg-slate-800 sm:hidden">
      {podeAdicionar && (
        <>
          <p className="mb-2 text-xs font-semibold text-gray-600 dark:text-gray-300">Adicionar produto</p>
          <div className="mb-2 grid grid-cols-3 gap-2">
            <BlocoAdicionar icone={<ScanLine />} onClick={onEscanear} quadro="bg-blue-600 text-white"
              bloco="border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">Escanear</BlocoAdicionar>
            <BlocoAdicionar icone={<Briefcase />} onClick={onUsoConsumo} quadro="bg-violet-600 text-white"
              bloco="border-violet-200 bg-violet-50 text-violet-900 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-200">Uso e consumo</BlocoAdicionar>
            <BlocoAdicionar icone={<PackagePlus />} onClick={onNovoProduto} quadro="bg-amber-400 text-amber-950"
              bloco="border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">Novo produto</BlocoAdicionar>
          </div>
        </>
      )}
      <button type="button" onClick={onEnviar} disabled={enviando || !podeEnviar}
        className={`flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold transition-colors ${podeEnviar ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30 active:bg-blue-700' : 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300'}`}>
        {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" aria-hidden="true" />}
        {enviando ? 'Enviando…' : `Enviar à CCI${!podeEnviar && faltam > 0 ? ` · ${faltam === 1 ? 'falta 1 item' : `faltam ${faltam} itens`}` : ''}`}
      </button>
    </div>

    <div className="pointer-events-none sticky bottom-[calc(4rem+env(safe-area-inset-bottom)+0.5rem)] z-20 hidden justify-end sm:flex lg:bottom-4">
      <div role="toolbar" aria-label="Ações da nota"
        className="pointer-events-auto flex gap-1 rounded-2xl border border-gray-200 bg-white p-1.5 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.3)] dark:border-white/10 dark:bg-slate-800">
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
          className={`${BOTAO} bg-blue-600 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500 dark:disabled:bg-white/10 dark:disabled:text-gray-400`}>
          {enviando ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Send className="h-4 w-4 shrink-0" aria-hidden="true" />}
          Enviar à CCI
        </button>
      </div>
    </div>
    </>
  );
}
