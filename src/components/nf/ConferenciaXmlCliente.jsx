// Conferência pelo XML — tela do cliente (Fase 3, regra da rede conferencia_xml).
// Mostra os itens da nota SEM a quantidade (conferência cega: a CCI vê a
// diferença). Para cada item o cliente confere (abre a busca já com o código de
// barras do XML) ou marca "Não veio". A nota só é enviada com tudo resolvido.

import { useRef, useState } from 'react';
import { ListChecks, CheckCircle2, PackageX, CircleDashed, ScanLine, Database, Paperclip, Upload, Loader2 } from 'lucide-react';
import * as nfService from '../../services/notaManifestacaoService';
import { ehXml } from '../../utils/nfeXml';
import { textoQuantidade } from '../../utils/nfQuantidade';

export default function ConferenciaXmlCliente({ nota, itens, produtos, ehAutosystem, readonly, onConferir, onAtualizar, onToast }) {
  const [ocupado, setOcupado] = useState(false);
  const arquivoRef = useRef(null);
  const porId = new Map((produtos || []).map(p => [p.id, p]));
  const anexosXml = (nota.arquivos || []).filter(a => a.tipo === 'nota_fiscal' && ehXml(a));
  const resolvidos = itens.filter(x => x.produto_id || x.nao_veio).length;

  const executar = async (fn, sucesso) => {
    setOcupado(true);
    try {
      const r = await fn();
      if (sucesso) onToast?.({ tipo: 'success', mensagem: typeof sucesso === 'function' ? sucesso(r) : sucesso });
      await onAtualizar?.();
    } catch (err) {
      onToast?.({ tipo: 'error', mensagem: err.message || String(err) });
    } finally { setOcupado(false); }
  };
  const msgImport = (r) => `Itens da nota carregados (${r.itens}). Confira cada um ou marque "Não veio".`;
  const btn = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 h-9 text-[12.5px] font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04] disabled:opacity-50';

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-blue-200 dark:border-blue-500/30 shadow-sm overflow-hidden">
      <div className="px-4 sm:px-5 py-3 border-b border-gray-100 dark:border-white/10 flex items-center gap-2 flex-wrap">
        <ListChecks className="h-4 w-4 text-blue-600 dark:text-blue-400" />
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Itens da nota</p>
        {itens.length > 0 && (
          <span className={`text-[11.5px] ${resolvidos === itens.length ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-500 dark:text-gray-400'}`}>
            · {resolvidos} de {itens.length} conferidos
          </span>
        )}
        {ocupado && <Loader2 className="h-4 w-4 animate-spin text-blue-600" />}
      </div>

      {itens.length === 0 ? (
        <div className="p-4 sm:p-5 text-sm text-gray-600 dark:text-gray-300">
          <p>Nesta rede a conferência é pela lista de itens da nota. Carregue os itens para começar.</p>
          {!readonly && (
            <div className="mt-3 flex gap-2 flex-wrap">
              <button className={btn} disabled={ocupado} onClick={() => executar(() => nfService.importarXmlDoErp(nota), msgImport)}
                title={ehAutosystem ? 'Procura no Autosystem e na SEFAZ' : 'Procura na SEFAZ'}>
                <Database className="h-4 w-4" /> Buscar itens da nota
              </button>
              {anexosXml.map(a => (
                <button key={a.id} className={btn} disabled={ocupado} title={a.nome_original}
                  onClick={() => executar(() => nfService.importarXmlDoAnexo(nota, a), msgImport)}>
                  <Paperclip className="h-4 w-4" /> Usar o XML anexado
                </button>
              ))}
              <button className={btn} disabled={ocupado} onClick={() => arquivoRef.current?.click()}>
                <Upload className="h-4 w-4" /> Enviar o XML da nota
              </button>
              <input ref={arquivoRef} type="file" accept=".xml,application/xml,text/xml" className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) executar(() => nfService.importarXmlArquivo(nota, f), msgImport);
                }} />
            </div>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-white/10">
          {itens.map(x => {
            const p = x.produto_id ? porId.get(x.produto_id) : null;
            return (
              <li key={x.id} className="px-4 sm:px-5 py-2.5 flex items-start gap-3">
                {p ? <CheckCircle2 className="h-5 w-5 text-emerald-500 flex-shrink-0 mt-0.5" />
                  : x.nao_veio ? <PackageX className="h-5 w-5 text-gray-400 flex-shrink-0 mt-0.5" />
                  : <CircleDashed className="h-5 w-5 text-amber-500 flex-shrink-0 mt-0.5" />}
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-gray-900 dark:text-gray-100">{x.descricao || '—'}</p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">{x.ean || x.ean_trib || `cód ${x.codigo_fornecedor || '—'}`}</p>
                  {p && <p className="text-[11.5px] text-emerald-700 dark:text-emerald-400">Conferido: {textoQuantidade(p)}</p>}
                  {x.nao_veio && <p className="text-[11.5px] text-gray-500">Não veio</p>}
                </div>
                {!readonly && (
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {!p && !x.nao_veio && (
                      <button className={btn} disabled={ocupado} onClick={() => onConferir?.(x)}>
                        <ScanLine className="h-4 w-4" /> Conferir
                      </button>
                    )}
                    {!p && (
                      <button className="text-[12px] text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 underline px-1" disabled={ocupado}
                        onClick={() => executar(() => nfService.marcarNaoVeio(x.id, !x.nao_veio))}>
                        {x.nao_veio ? 'Desfazer' : 'Não veio'}
                      </button>
                    )}
                    {p && (
                      <button className="text-[12px] text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 underline px-1" disabled={ocupado}
                        title="Desliga este item do produto conferido"
                        onClick={() => executar(() => nfService.ligarItemXml(x.id, null))}>
                        Desfazer
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
