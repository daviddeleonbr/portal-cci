// Barra fixa da nota (cliente): adicionar produto e enviar à CCI, sempre no mesmo
// lugar, para os botões não andarem conforme a lista cresce. Fica ACIMA da barra
// inferior do celular (h-16 + área segura do iPhone, visível abaixo de lg).
// Camada 20: abaixo do cabeçalho (30), do menu "Mais" (fundo 30, gaveta 40) e das janelas (50).
// Celular: painel de ponta a ponta com os quatro botões numa linha só; tablet e computador: barra compacta à direita, em linha.

import { Briefcase, Loader2, PackagePlus, ScanLine, Send } from 'lucide-react';

const BOTAO = 'inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600';

function Adicionar({ icone, cor, children, ...props }) {
  return (
    <button type="button" {...props} className={`${BOTAO} text-gray-700 hover:bg-gray-100 active:bg-gray-100 dark:text-gray-200 dark:hover:bg-white/[0.08] dark:active:bg-white/[0.08]`}>
      <span className={`shrink-0 [&>svg]:h-4 [&>svg]:w-4 ${cor}`} aria-hidden="true">{icone}</span> {children}
    </button>
  );
}

const BLOCO = 'flex h-[72px] min-w-0 flex-col items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl text-[11px] font-semibold tracking-tight transition max-[350px]:text-[10px] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600';

function BlocoAdicionar({ icone, quadro, children, ...props }) {
  return (
    <button type="button" {...props} className={`${BLOCO} text-gray-800 active:bg-gray-100 dark:text-gray-100 dark:active:bg-white/[0.08]`}>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-md [&>svg]:h-5 [&>svg]:w-5 ${quadro}`} aria-hidden="true">{icone}</span>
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
      className={`sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-4 -mb-6 grid gap-1 rounded-t-3xl border-t border-gray-200 bg-white px-2.5 pb-2 pt-2.5 shadow-[0_-10px_28px_-10px_rgba(15,23,42,0.28)] dark:border-white/10 dark:bg-slate-800 sm:hidden ${podeAdicionar ? 'grid-cols-4' : ''}`}>
      {podeAdicionar && (
        <>
          <BlocoAdicionar icone={<ScanLine />} onClick={onEscanear} quadro="bg-blue-600 text-white shadow-blue-600/30">Escanear</BlocoAdicionar>
          <BlocoAdicionar icone={<Briefcase />} onClick={onUsoConsumo} quadro="bg-violet-600 text-white shadow-violet-600/30">Uso e consumo</BlocoAdicionar>
          <BlocoAdicionar icone={<PackagePlus />} onClick={onNovoProduto} quadro="bg-amber-400 text-amber-950 shadow-amber-500/30">Novo produto</BlocoAdicionar>
        </>
      )}
      <button type="button" onClick={onEnviar} disabled={enviando || !podeEnviar}
        aria-label={podeEnviar || !faltam ? undefined : `Enviar à CCI: ${faltam === 1 ? 'falta 1 item' : `faltam ${faltam} itens`}`}
        className={`${BLOCO} ${podeAdicionar ? '' : '!h-12 !flex-row !text-sm'} ${podeEnviar ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30 active:bg-blue-700' : 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300'}`}>
        <span className={`relative flex items-center justify-center ${podeAdicionar ? 'h-8 w-8' : ''}`}>
          {enviando ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" aria-hidden="true" />}
          {!podeEnviar && faltam > 0 && (
            <span className={`flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-400 px-1 text-[11px] font-bold tracking-normal text-amber-950 ${podeAdicionar ? 'absolute -right-1.5 -top-0.5' : 'order-first mr-2'}`} aria-hidden="true">{faltam}</span>
          )}
        </span>
        {enviando ? 'Enviando…' : 'Enviar à CCI'}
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
