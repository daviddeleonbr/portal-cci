// Fallback leve enquanto o chunk de uma página carregada sob demanda baixa
// (aparece só por um instante — ver lib/lazyComRetry.js e App.jsx).
export default function CarregandoPagina() {
  return (
    <div className="flex items-center justify-center py-24" aria-busy="true" aria-live="polite">
      <div className="h-6 w-6 rounded-full border-2 border-gray-300 border-t-gray-600 animate-spin" />
    </div>
  );
}
