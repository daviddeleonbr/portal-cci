// Título da página dentro do conteúdo (admin, ≥lg), só no "Menu no topo": lá o
// cabeçalho é ocupado pelo menu. Nos outros modos o título fica no Header.
import { usePageHeader } from './PageHeaderContext';

export default function TituloNaPagina() {
  const { title, description } = usePageHeader();
  if (!title) return null;
  return (
    <div className="mb-6 hidden min-w-0 lg:block">
      <h1 className="truncate font-display text-[22px] font-semibold leading-tight tracking-tight text-gray-900">{title}</h1>
      {description && <p className="mt-1 truncate text-[13px] text-gray-500">{description}</p>}
    </div>
  );
}
