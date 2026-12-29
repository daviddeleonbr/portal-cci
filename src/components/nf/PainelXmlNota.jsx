// Itens do XML da nota × itens conferidos pelo cliente — tela da CCI (Fase 3,
// migration 263). Importa o XML (ERP Autosystem, XML anexado pelo cliente ou
// arquivo), liga cada item do XML a um item conferido com o fator (1 CX = 12 un),
// grava o vínculo da rede para as próximas notas e compara quantidade e preço
// (última compra no Webposto).

import { useMemo, useRef, useState } from 'react';
import {
  FileCode2, Loader2, Database, Paperclip, Upload, Link2, Sparkles, Tags, AlertTriangle,
} from 'lucide-react';
import * as nfService from '../../services/notaManifestacaoService';
import { ehXml, compararQuantidade, compararPreco } from '../../utils/nfeXml';
import { formatCurrency } from '../../utils/format';

const fmtNum = (v, casas = 4) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: casas });

const SITUACAO = {
  confere:     { label: 'Confere',      cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' },
  falta:       { label: 'Falta',        cls: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' },
  sobra:       { label: 'Sobra',        cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
  nao_veio:    { label: 'Não veio',     cls: 'bg-gray-100 text-gray-600 dark:bg-white/[0.06] dark:text-gray-300' },
  sem_ligacao: { label: 'Sem ligação',  cls: 'bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300' },
};
const ORIGEM_VINCULO = { manual: 'ligado pela CCI', de_para: 'vínculo da rede', erp: 'vínculo do ERP', ean: 'código de barras', cliente: 'ligado pelo cliente' };
const ORIGEM_XML = { erp: 'do ERP', anexo: 'do anexo', arquivo: 'de arquivo', sefaz: 'da SEFAZ' };

export default function PainelXmlNota({ nota, itens, ehAutosystem, podeEditar, onAtualizar, onToast }) {
  const [ocupado, setOcupado] = useState(null);       // texto da ação em andamento
  const [compras, setCompras] = useState(null);       // { ref: ultima } (Webposto)
  const arquivoRef = useRef(null);
  const produtos = useMemo(() => nota.produtos || [], [nota.produtos]);
  const porId = useMemo(() => new Map(produtos.map(p => [p.id, p])), [produtos]);
  const anexosXml = (nota.arquivos || []).filter(a => a.tipo === 'nota_fiscal' && ehXml(a));

  const executar = async (rotulo, fn, sucesso) => {
    setOcupado(rotulo);
    try {
      const r = await fn();
      if (sucesso) onToast?.({ tipo: 'success', mensagem: typeof sucesso === 'function' ? sucesso(r) : sucesso });
      await onAtualizar?.();
    } catch (err) {
      onToast?.({ tipo: 'error', mensagem: err.message || String(err) });
    } finally { setOcupado(null); }
  };
  const msgImport = (r) => `${r.itens} item(ns) do XML importado(s), ${r.ligados} ligado(s) sozinho(s)`;

  const ligados = new Set(itens.map(x => x.produto_id).filter(Boolean));
  const conferidosSemXml = itens.length ? produtos.filter(p => !ligados.has(p.id)) : [];
  const resumo = itens.reduce((c, x) => {
    const s = compararQuantidade(x, porId.get(x.produto_id)).situacao;
    c[s] = (c[s] || 0) + 1;
    return c;
  }, {});

  const btn = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 py-1.5 text-[12px] font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04] disabled:opacity-50';

  const botoesImportar = podeEditar && (
    <>
      <button className={btn} disabled={!!ocupado} title={ehAutosystem ? 'Procura no Autosystem e, se não houver, na SEFAZ (certificado A1)' : 'Procura na SEFAZ com o certificado A1 da empresa'}
        onClick={() => executar('erp', () => nfService.importarXmlDoErp(nota), msgImport)}>
        <Database className="h-3.5 w-3.5" /> {ehAutosystem ? 'Buscar no ERP / SEFAZ' : 'Buscar na SEFAZ'}
      </button>
      {anexosXml.map(a => (
        <button key={a.id} className={btn} disabled={!!ocupado} title={a.nome_original}
          onClick={() => executar('anexo', () => nfService.importarXmlDoAnexo(nota, a), msgImport)}>
          <Paperclip className="h-3.5 w-3.5" /> Usar o XML anexado
        </button>
      ))}
      <button className={btn} disabled={!!ocupado} onClick={() => arquivoRef.current?.click()}>
        <Upload className="h-3.5 w-3.5" /> Enviar arquivo XML
      </button>
      <input ref={arquivoRef} type="file" accept=".xml,application/xml,text/xml" className="hidden"
        onChange={e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) executar('arquivo', () => nfService.importarXmlArquivo(nota, f), msgImport);
        }} />
    </>
  );

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200/60 dark:border-white/10 shadow-sm overflow-hidden">
      <div className="px-4 sm:px-5 py-3 border-b border-gray-100 dark:border-white/10 flex items-center gap-2 flex-wrap">
        <FileCode2 className="h-4 w-4 text-gray-400" />
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Itens da nota (XML)</p>
        {nota.xml_importado_em && (
          <span className="text-[11px] text-gray-400 dark:text-gray-500">
            · {itens.length} itens {ORIGEM_XML[nota.xml_origem] || ''} em {new Date(nota.xml_importado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
          </span>
        )}
        {ocupado && <Loader2 className="h-4 w-4 animate-spin text-blue-600" />}
        <div className="ml-auto flex items-center gap-1.5 flex-wrap">
          {itens.length > 0 && podeEditar && (
            <button className={btn} disabled={!!ocupado} title="Liga de novo o que estiver sem ligação (vínculos da rede, ERP e código de barras)"
              onClick={() => executar('religar', () => nfService.religarXml(nota.id), (n) => `${n} item(ns) ligado(s)`)}>
              <Link2 className="h-3.5 w-3.5" /> Religar
            </button>
          )}
          {itens.length > 0 && ehAutosystem && podeEditar && (
            <button className={btn} disabled={!!ocupado} title="Busca no Autosystem o produto e o fator de cada código do fornecedor"
              onClick={() => executar('sugerir', () => nfService.sugerirDoErp(nota.id), (r) => `${r?.sugeridos || 0} sugestão(ões) do ERP, ${r?.ligados || 0} ligado(s)`)}>
              <Sparkles className="h-3.5 w-3.5" /> Vínculos do ERP
            </button>
          )}
          {itens.length > 0 && !ehAutosystem && (
            <button className={btn} disabled={!!ocupado} title="Compara o valor desta nota com a última compra de cada produto no Webposto"
              onClick={async () => {
                setOcupado('precos');
                try { setCompras(await nfService.ultimasCompras(nota.id)); }
                catch (err) { onToast?.({ tipo: 'error', mensagem: err.message }); }
                finally { setOcupado(null); }
              }}>
              <Tags className="h-3.5 w-3.5" /> Comparar preços
            </button>
          )}
          {itens.length > 0 && botoesImportar}
        </div>
      </div>

      {itens.length === 0 ? (
        <div className="p-5 text-sm text-gray-600 dark:text-gray-300">
          <p>O XML ainda não foi importado. Com ele, a CCI confere item a item (quantidade e preço) e liga cada produto do fornecedor ao produto do ERP.</p>
          {!ehAutosystem && anexosXml.length === 0 && (
            <p className="mt-1 text-[12px] text-gray-500 dark:text-gray-400">No Webposto o XML não fica no sistema: busque na SEFAZ (precisa do certificado A1 da empresa), use o XML que o cliente anexou ou envie o arquivo.</p>
          )}
          <div className="mt-3 flex gap-2 flex-wrap">{botoesImportar}</div>
        </div>
      ) : (
        <>
          <div className="px-4 sm:px-5 py-2 text-[11.5px] text-gray-600 dark:text-gray-300 flex gap-3 flex-wrap border-b border-gray-100 dark:border-white/10">
            {['confere', 'falta', 'sobra', 'sem_ligacao', 'nao_veio'].filter(k => resumo[k]).map(k => (
              <span key={k} className={`px-2 py-0.5 rounded-full ${SITUACAO[k].cls}`}>{resumo[k]} {SITUACAO[k].label.toLowerCase()}</span>
            ))}
            {conferidosSemXml.length > 0 && (
              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" /> {conferidosSemXml.length} conferido(s) sem item no XML: {conferidosSemXml.map(p => p.descricao || p.codigo_barras || '—').join(', ')}
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[1050px]">
              <thead>
                <tr className="text-left text-[10px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider border-b border-gray-200 dark:border-white/10">
                  <th className="px-3 py-2 w-8">#</th>
                  <th className="px-3 py-2">No XML</th>
                  <th className="px-3 py-2 text-right">Qtd XML</th>
                  <th className="px-3 py-2 w-20">Fator</th>
                  <th className="px-3 py-2 text-right">Esperado</th>
                  <th className="px-3 py-2">Conferido pelo cliente</th>
                  <th className="px-3 py-2">Situação</th>
                  <th className="px-3 py-2 text-right">Valor unit.</th>
                  {compras && <th className="px-3 py-2 text-right">Última compra</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                {itens.map(x => (
                  <LinhaXml key={x.id} x={x} produtos={produtos} conferido={porId.get(x.produto_id)}
                    compras={compras} podeEditar={podeEditar && !ocupado}
                    onVincular={(produtoId, fator) => executar('vincular', () => nfService.vincularItemXml(x.id, produtoId, fator))}
                    onNaoVeio={(v) => executar('nao_veio', () => nfService.marcarNaoVeio(x.id, v))} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function LinhaXml({ x, produtos, conferido, compras, podeEditar, onVincular, onNaoVeio }) {
  const [fator, setFator] = useState(String(x.fator ?? 1));
  const q = compararQuantidade(x, conferido);
  const sit = SITUACAO[q.situacao];
  const ultima = compras && conferido ? compras[String(conferido.codigo_interno || '').trim().replace(/^0+/, '')] : null;
  const preco = compras ? compararPreco(x, conferido, ultima) : null;
  const fatorNum = Number(String(fator).replace(',', '.'));

  return (
    <tr className="align-top">
      <td className="px-3 py-2 font-mono text-gray-400">{x.n_item}</td>
      <td className="px-3 py-2">
        <p className="text-gray-900 dark:text-gray-100 font-medium">{x.descricao || '—'}</p>
        <p className="text-[10.5px] text-gray-500 dark:text-gray-400 font-mono">
          cód {x.codigo_fornecedor || '—'}{x.ean ? ` · EAN ${x.ean}` : ''}{x.ean_trib && x.ean_trib !== x.ean ? ` · un ${x.ean_trib}` : ''}
        </p>
        {!x.produto_id && x.sugestao_codigo && (
          <p className="text-[10.5px] text-blue-700 dark:text-blue-300">ERP: {x.sugestao_codigo} · {x.sugestao_descricao} × {fmtNum(x.sugestao_fator)}</p>
        )}
      </td>
      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{fmtNum(x.quantidade)} {x.unidade}</td>
      <td className="px-3 py-2">
        <input type="text" inputMode="decimal" value={fator} disabled={!podeEditar || !x.produto_id}
          onChange={e => setFator(e.target.value)}
          onBlur={() => { if (x.produto_id && fatorNum > 0 && fatorNum !== Number(x.fator)) onVincular(x.produto_id, fatorNum); }}
          title="Quantas unidades vêm em 1 unidade do XML (ex.: 1 CX = 12)"
          className="w-16 h-7 px-1.5 rounded-md border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-right font-mono" />
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{q.esperado != null ? fmtNum(q.esperado) : '—'}</td>
      <td className="px-3 py-2 min-w-[240px]">
        <select value={x.produto_id || ''} disabled={!podeEditar}
          onChange={e => onVincular(e.target.value || null, e.target.value ? (fatorNum > 0 ? fatorNum : 1) : 1)}
          className="w-full h-7 rounded-md border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-[11.5px]">
          <option value="">— sem ligação —</option>
          {produtos.map(p => (
            <option key={p.id} value={p.id}>
              {(p.descricao || p.codigo_barras || 'item').slice(0, 40)}{p.codigo_interno ? ` · ${p.codigo_interno}` : ''} · {fmtNum(p.quantidade)} {p.tanques?.length ? 'L' : 'un'}
            </option>
          ))}
        </select>
        {x.vinculo_origem && <p className="text-[10px] text-gray-400 mt-0.5">{ORIGEM_VINCULO[x.vinculo_origem]}</p>}
      </td>
      <td className="px-3 py-2">
        <span className={`inline-block px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${sit.cls}`}>
          {sit.label}{q.dif ? ` ${q.dif > 0 ? '+' : ''}${fmtNum(q.dif)}` : ''}
        </span>
        {podeEditar && !x.produto_id && (
          <button onClick={() => onNaoVeio(!x.nao_veio)} className="block mt-1 text-[10.5px] text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 underline">
            {x.nao_veio ? 'Desfazer "não veio"' : 'Marcar "não veio"'}
          </button>
        )}
      </td>
      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{formatCurrency(x.valor_unitario)}</td>
      {compras && (
        <td className="px-3 py-2 text-right whitespace-nowrap">
          {!preco || ['sem_ligacao', 'sem_historico'].includes(preco.situacao)
            ? <span className="text-gray-400">{preco?.situacao === 'sem_historico' ? 'sem histórico' : '—'}</span>
            : preco.situacao === 'sem_comparacao'
              ? <span className="text-gray-400" title="Embalagem diferente da última compra">{formatCurrency(preco.anterior)} (outra emb.)</span>
              : (
                <span className={preco.situacao === 'confere' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}
                  title={`Última compra em ${ultima?.data || '—'} · comparado por ${preco.modo === 'unidade' ? 'unidade' : 'embalagem'}`}>
                  {formatCurrency(preco.anterior)}{preco.modo === 'unidade' ? '/un' : ''}
                  {preco.situacao === 'diferente' && <> ({preco.pct > 0 ? '+' : ''}{fmtNum(preco.pct, 1)}%)</>}
                </span>
              )}
        </td>
      )}
    </tr>
  );
}
