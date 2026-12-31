// Item da nota no celular: nome à esquerda, quantidade à direita. O cartão
// inteiro abre "Editar item", onde ficam destinação, bonificação e remover.
// Só vira selo o que foge do padrão (estoque, sem bonificação, já cadastrado).

import { ChevronRight } from 'lucide-react';
import { textoQuantidade } from '../../utils/nfQuantidade';
import { dataParaValidade } from '../../utils/nfManifestacao';
import { tanquesComLitros, fmtLitros } from '../../utils/nfTanques';

function Selo({ cor, children }) {
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${cor}`}>{children}</span>;
}

export default function ProdutoCardNf({ produto, numero, readonly, sistemaLabel = 'Webposto', onAbrir }) {
  const usoConsumo = produto.tipo_destinacao === 'uso_consumo';
  const tanques = tanquesComLitros(produto);
  const total = Number(produto.quantidade) || 0;
  const texto = textoQuantidade(produto);
  const embalado = !tanques.length && Number(produto.unidades_por_embalagem) > 0;
  return (
    <button type="button" onClick={onAbrir} aria-label={`${readonly ? 'Ver' : 'Editar'} item ${numero}: ${produto.descricao || 'sem descrição'}, ${texto}`}
      className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-gray-50 dark:active:bg-white/[0.04]">
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-semibold leading-snug line-clamp-2 ${produto.descricao ? 'text-gray-900 dark:text-gray-100' : 'italic text-gray-400'}`}>
          {produto.descricao || 'Sem descrição'}
        </span>
        {(produto.codigo_barras || produto.codigo_interno) && (
          <span className="mt-0.5 block truncate text-xs tabular-nums text-gray-500 dark:text-gray-400">
            {[produto.codigo_barras, !produto.produto_novo && produto.codigo_interno && `cód. ${produto.codigo_interno}`].filter(Boolean).join(' · ')}
          </span>
        )}
        {embalado && <span className="mt-0.5 block text-xs text-gray-600 dark:text-gray-300">{texto}</span>}
        {produto.validade && <span className="mt-0.5 block text-xs tabular-nums text-gray-600 dark:text-gray-300">Validade: {dataParaValidade(produto.validade)}</span>}
        {tanques.map((t) => (
          <span key={t.codigo} className="mt-0.5 block text-xs tabular-nums text-gray-600 dark:text-gray-300">{t.nome}: {fmtLitros(t.litros)}</span>
        ))}
        {(usoConsumo || produto.bonificacao || produto.produto_novo) && (
          <span className="mt-1.5 flex flex-wrap gap-1">
            {usoConsumo && <Selo cor="bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-300">Uso e consumo</Selo>}
            {produto.bonificacao && <Selo cor="bg-pink-100 text-pink-800 dark:bg-pink-500/20 dark:text-pink-300">Bonificação</Selo>}
            {produto.produto_novo && <Selo cor="bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">Novo: a CCI cadastra no {sistemaLabel}</Selo>}
          </span>
        )}
        {produto.motivo_devolucao && (
          <span className="mt-2 block rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
            <strong className="font-semibold">⚠ Corrigir: </strong>{produto.motivo_devolucao}
          </span>
        )}
      </span>
      <span className="shrink-0 text-right">
        <span className="block text-lg font-bold leading-tight tabular-nums text-gray-900 dark:text-gray-100">{total.toLocaleString('pt-BR')}</span>
        <span className="block text-[11px] text-gray-500 dark:text-gray-400">{tanques.length ? 'litros' : total === 1 ? 'unidade' : 'unidades'}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
    </button>
  );
}
