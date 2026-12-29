// Envio da nota quando a empresa tem certificado A1 (migration 277, D42) — tela do
// recebedor: dá a Ciência e os itens vêm da SEFAZ (ou do ERP) na ordem da nota. Ele
// toca em cada item para achar o produto do ERP pelo código de barras e informar a
// quantidade (a busca abre na página); o item ligado fica marcado como conferido e
// pode ser editado até o envio. As fotos e o envio também ficam na página.
// Se a SEFAZ não entregar a lista, o caminho manual (escanear produto) continua lá.

import { useCallback, useEffect, useRef, useState } from 'react';
import { BadgeCheck, Check, CheckCircle2, CircleDashed, ListChecks, Loader2, PackageX, Pencil, RefreshCw, ScanLine } from 'lucide-react';
import * as nfService from '../../services/notaManifestacaoService';
import { itensPendentes, passosDoEnvio, valorDoItem } from '../../utils/nfEnvioCertificado';
import { fmtQtd, textoQuantidade } from '../../utils/nfQuantidade';
import { fmtLitros, tanquesComLitros, temTanques } from '../../utils/nfTanques';
import { formatCurrency } from '../../utils/format';

// O XML completo pode demorar a sair depois da Ciência, e a SEFAZ aceita uma
// consulta por minuto por nota: tenta de novo sozinho algumas vezes.
const ESPERA_S = 65;
const MAX_TENTATIVAS = 4;

const btnPrim = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 text-white px-4 h-11 text-sm font-semibold hover:bg-blue-700 disabled:opacity-50';const btnItem = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 h-10 text-[13px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-gray-50 dark:hover:bg-white/[0.04] disabled:opacity-50';

export default function EnvioComCertificado({
  nota, itens, produtos, sefaz, cego = false, readonly, temFotoNota, temBoleto,
  onConferir, onEditar, onAtualizar, onToast,
}) {
  const [ocupado, setOcupado] = useState(null);     // 'ciencia' | 'itens' | id do item
  const [aviso, setAviso] = useState('');
  const [espera, setEspera] = useState(0);          // segundos para a próxima tentativa
  const tentativas = useRef(0);
  const cienciaFeita = !!(sefaz?.ciencia_em || sefaz?.confirmacao_em);
  const passos = passosDoEnvio({ cienciaFeita, itens, temFotoNota, temBoleto });
  const porId = new Map((produtos || []).map(p => [p.id, p]));
  const pendentes = itensPendentes(itens);
  const valorConferido = itens.filter(x => x.produto_id).reduce((s, x) => s + valorDoItem(x), 0);

  const buscarItens = useCallback(async ({ repetir = false } = {}) => {
    if (!repetir) tentativas.current = 0;
    tentativas.current += 1;
    setEspera(0); setAviso(''); setOcupado('itens');
    try {
      const r = await nfService.importarXmlDoErp(nota);
      onToast?.({ tipo: 'success', mensagem: `${r.itens} ${r.itens === 1 ? 'item carregado' : 'itens carregados'}. Toque em cada um para conferir.` });
      await onAtualizar?.();
    } catch (err) {
      setAviso(err.message || String(err));
      if (tentativas.current < MAX_TENTATIVAS) setEspera(ESPERA_S);
    } finally { setOcupado(null); }
  }, [nota, onAtualizar, onToast]);

  // Contagem até a próxima tentativa (para se os itens chegarem por outro caminho).
  useEffect(() => {
    if (!espera || itens.length || readonly) return undefined;
    const t = setTimeout(() => {
      if (espera === 1) buscarItens({ repetir: true });
      else setEspera(espera - 1);
    }, 1000);
    return () => clearTimeout(t);
  }, [espera, itens.length, readonly, buscarItens]);

  const darCiencia = async () => {
    setOcupado('ciencia'); setAviso('');
    try {
      const r = await nfService.darCiencia(nota.id);
      // Passou dos 10 dias: a Ciência não é mais aceita, mas a nota pode já ter o XML liberado.
      if (!r?.prazo_vencido) await onAtualizar?.();
      await buscarItens();
      if (r?.prazo_vencido) {
        setAviso(a => (a ? 'A SEFAZ só aceita a Ciência até 10 dias depois da emissão, e os itens não estão liberados. Adicione os produtos abaixo ou fale com a CCI.' : a));
        setEspera(0);
      }
    } catch (err) {
      setAviso(err.message || String(err));
      setOcupado(null);
    }
  };

  const naItem = async (id, fn) => {
    setOcupado(id);
    try { await fn(); await onAtualizar?.(); }
    catch (err) { onToast?.({ tipo: 'error', mensagem: err.message || String(err) }); }
    finally { setOcupado(null); }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-blue-200 dark:border-blue-500/30 shadow-sm overflow-hidden">
      <ol className="grid grid-cols-4 border-b border-gray-100 dark:border-white/10" aria-label="Passos para enviar a nota">
        {passos.map((p, i) => (
          <li key={p.chave} className="px-1 py-3 flex flex-col items-center gap-1 text-center">
            <span className={`h-6 w-6 rounded-full flex items-center justify-center text-[11px] font-bold ${p.feito
              ? 'bg-emerald-500 text-white' : 'bg-gray-100 dark:bg-white/[0.08] text-gray-600 dark:text-gray-300'}`}>
              {p.feito ? <Check className="h-3.5 w-3.5" aria-label="feito" /> : i + 1}
            </span>
            <span className="text-[11px] leading-tight text-gray-600 dark:text-gray-300">{p.rotulo}</span>
          </li>
        ))}
      </ol>

      {itens.length === 0 ? (
        <div className="p-4 sm:p-5">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            {cienciaFeita ? 'Ciência registrada. Falta carregar os itens.' : 'Dê a ciência para carregar os itens da nota'}
          </p>
          <p className="mt-1 text-[13px] text-gray-600 dark:text-gray-300">
            {cienciaFeita
              ? 'A lista vem da SEFAZ na mesma ordem da nota.'
              : 'A ciência avisa a SEFAZ que a empresa conhece esta nota. Ela não confirma o recebimento da mercadoria.'}
          </p>
          {!readonly && (
            <button className={`${btnPrim} mt-3 w-full sm:w-auto`} disabled={!!ocupado} onClick={() => (cienciaFeita ? buscarItens() : darCiencia())}>
              {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : cienciaFeita ? <RefreshCw className="h-4 w-4" /> : <BadgeCheck className="h-4 w-4" />}
              {ocupado === 'ciencia' ? 'Registrando a ciência…' : ocupado === 'itens' ? 'Buscando os itens…' : cienciaFeita ? 'Buscar os itens' : 'Dar ciência e buscar os itens'}
            </button>
          )}
          {aviso && (
            <div className="mt-3 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 p-3 text-[13px] text-amber-900 dark:text-amber-200" role="status">
              <p>{aviso}</p>
              {espera > 0 && <p className="mt-1">Nova tentativa em {espera} s.</p>}
              <p className="mt-1">Se preferir não esperar, adicione os produtos abaixo.</p>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="px-4 sm:px-5 py-3 border-b border-gray-100 dark:border-white/10">
            <div className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Itens da nota</p>
              <span className={`ml-auto text-[12px] tabular-nums ${pendentes ? 'text-gray-500 dark:text-gray-400' : 'font-semibold text-emerald-700 dark:text-emerald-400'}`}>
                {itens.length - pendentes} de {itens.length} resolvidos
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-gray-500 dark:text-gray-400">
              {!readonly && pendentes > 0 && 'Toque no item para buscar o produto e informar a quantidade. '}
              <span className="tabular-nums whitespace-nowrap">Conferido: {formatCurrency(valorConferido)} de {formatCurrency(nota.valor)}</span>
            </p>
          </div>
          <ul className="divide-y divide-gray-100 dark:divide-white/10">
            {itens.map(x => (
              <ItemDaNota key={x.id} x={x} produto={x.produto_id ? porId.get(x.produto_id) : null}
                cego={cego} readonly={readonly} ocupado={ocupado === x.id} travado={!!ocupado}
                onConferir={() => onConferir?.(x)} onEditar={() => onEditar?.(x)}
                onNaoVeio={() => naItem(x.id, () => nfService.marcarNaoVeio(x.id, !x.nao_veio))} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function ItemDaNota({ x, produto, cego, readonly, ocupado, travado, onConferir, onEditar, onNaoVeio }) {
  const conferido = !!x.produto_id;
  const pendente = !conferido && !x.nao_veio;
  const link = 'h-10 px-1 text-[12.5px] text-gray-600 dark:text-gray-300 underline underline-offset-2 hover:text-gray-900 dark:hover:text-white disabled:opacity-50';
  const cabecalho = (
    <>
      <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{x.n_item}. {x.descricao || 'Sem descrição'}</span>
      <span className="block text-[11.5px] text-gray-500 dark:text-gray-400">
        <span className="font-mono">{x.ean_trib || x.ean || `cód. ${x.codigo_fornecedor || '—'}`}</span>
        {!cego && <> · na nota: <strong className="font-semibold text-gray-700 dark:text-gray-200">{fmtQtd(x.quantidade)} {x.unidade}</strong></>}
      </span>
    </>
  );

  return (
    <li className={`flex items-start gap-3 px-4 sm:px-5 py-3 ${conferido ? 'bg-emerald-50/60 dark:bg-emerald-500/[0.07]' : ''}`}>
      {conferido ? <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5" aria-hidden="true" />
        : x.nao_veio ? <PackageX className="h-5 w-5 text-gray-400 flex-shrink-0 mt-0.5" aria-hidden="true" />
        : <CircleDashed className="h-5 w-5 text-amber-500 flex-shrink-0 mt-0.5" aria-hidden="true" />}

      <div className="min-w-0 flex-1">
        {pendente && !readonly
          ? <button type="button" onClick={onConferir} disabled={travado} className="block w-full text-left">{cabecalho}</button>
          : cabecalho}
        {x.nao_veio && <p className="mt-0.5 text-[13px] text-gray-500 dark:text-gray-400">Não veio</p>}
        {conferido && (
          <div className="mt-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white">
              <Check className="h-3 w-3" aria-hidden="true" /> Conferido
            </span>
            {produto && (
              <>
                <p className="mt-1 text-[13px] text-gray-800 dark:text-gray-200">
                  {produto.descricao || 'Produto sem descrição'}
                  {produto.codigo_interno && <span className="font-mono text-[11.5px] text-gray-500 dark:text-gray-400"> · cód. {produto.codigo_interno}</span>}
                </p>
                <p className="text-[13px] tabular-nums text-gray-700 dark:text-gray-300">
                  {textoQuantidade(produto)}
                  {Number(produto.valor_unitario) > 0 && <> · {Number(produto.valor_unitario).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 4 })} por {temTanques(produto) ? 'litro' : 'unidade'}</>}
                </p>
                {tanquesComLitros(produto).map(t => (
                  <p key={t.codigo} className="text-[13px] tabular-nums text-gray-700 dark:text-gray-300">{t.nome}: <strong className="font-semibold">{fmtLitros(t.litros)}</strong></p>
                ))}
                {(produto.produto_novo || produto.bonificacao || produto.tipo_destinacao === 'uso_consumo') && (
                  <p className="text-[12px] text-gray-600 dark:text-gray-400">
                    {[produto.produto_novo && 'Produto novo', produto.bonificacao && 'Bonificação', produto.tipo_destinacao === 'uso_consumo' && 'Uso e consumo'].filter(Boolean).join(' · ')}
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {!readonly && (
        <div className="flex flex-shrink-0 flex-col items-end">
          {pendente && (
            <>
              <button className={btnItem} disabled={travado} onClick={onConferir}><ScanLine className="h-4 w-4" /> Conferir</button>
              <button className={link} disabled={travado} onClick={onNaoVeio}>{ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Não veio'}</button>
            </>
          )}
          {conferido && produto && <button className={btnItem} disabled={travado} onClick={onEditar}><Pencil className="h-4 w-4" /> Editar</button>}
          {x.nao_veio && <button className={link} disabled={travado} onClick={onNaoVeio}>{ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Desfazer'}</button>}
        </div>
      )}
    </li>
  );
}
