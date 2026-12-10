// Controle de acessibilidade "Tamanho do texto": A− / A / A+ (três tamanhos).
// Muda os textos de leitura (classe .texto-leitura) e fica salvo no aparelho.
import { TAMANHOS_TEXTO, useTamanhoTexto } from '../../hooks/useTamanhoTexto';

const LETRA = { normal: 'text-[12px]', grande: 'text-[15px]', muito_grande: 'text-[18px]' };

export default function ControleTamanhoTexto({ className = '' }) {
  const [tamanho, definir] = useTamanhoTexto();
  return (
    <div role="group" aria-label="Tamanho do texto" title="Tamanho do texto"
      className={`inline-flex items-center rounded-lg border border-gray-200 bg-white p-0.5 dark:border-white/10 dark:bg-slate-800 ${className}`}>
      {TAMANHOS_TEXTO.map(t => {
        const ativo = tamanho === t.key;
        return (
          <button key={t.key} type="button" onClick={() => definir(t.key)} aria-pressed={ativo} aria-label={t.rotulo}
            className={`grid h-8 min-w-[2.25rem] place-items-center rounded-md px-1.5 font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${LETRA[t.key]} ${ativo
              ? 'bg-blue-600 text-white'
              : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/10'}`}>
            A
          </button>
        );
      })}
    </div>
  );
}
