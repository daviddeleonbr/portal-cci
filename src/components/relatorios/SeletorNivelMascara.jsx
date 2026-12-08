// "Detalhar até" das máscaras (DRE e Fluxo de Caixa) — utils/niveisMascara.
// "Detalhar até": nível 1 = só os grupos principais; "Contas" abre tudo até as contas.
// atual null = aberto à mão (nenhum botão marcado).
export default function SeletorNivelMascara({ niveis, atual, onChange, className = '' }) {
  if (!niveis?.length) return null;
  const opcoes = [...niveis.map(n => ({ v: n, label: String(n), title: n === 1 ? 'Só os grupos principais' : `Até o nível ${n} da máscara` })),
    { v: 'contas', label: 'Contas', title: 'Todos os grupos abertos, com as contas' }];
  return (
    <div className={`flex items-center gap-1.5 no-print ${className}`}>
      <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap">Detalhar até</span>
      <div role="radiogroup" aria-label="Detalhar até" className="inline-flex gap-0.5 rounded-lg bg-gray-100 p-0.5">
        {opcoes.map(o => (
          <button key={o.v} type="button" role="radio" aria-checked={atual === o.v} title={o.title}
            onClick={() => onChange(o.v)}
            className={`min-w-[28px] rounded-md px-2 py-1 text-[11.5px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
              atual === o.v ? 'bg-white font-semibold text-gray-900 shadow-sm ring-1 ring-black/5' : 'font-medium text-gray-500 hover:text-gray-800'}`}>
            {o.label}
          </button>
        ))}
      </div>
      {atual == null && <span className="text-[10.5px] text-gray-400">personalizado</span>}
    </div>
  );
}
