// Sincronização da fila da CCI: de uma rede (com as regras dela e as notas sem
// empresa) ou o resumo das redes visíveis. Aberto pelo botão do topo da fila.

import { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, CloudDownload, Fuel, RefreshCw, ShieldCheck } from 'lucide-react';
import ModalFornecedoresCombustivel from './ModalFornecedoresCombustivel';
import * as nfService from '../../services/notaManifestacaoService';
import { formatCurrency } from '../../utils/format';

function fmtData(iso) {
  if (!iso) return '—';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '—';
}

function fmtDataHora(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return '—';
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// rede: { ehAs, id, chaveApiId, asRedeId } ou null (resumo). Use `key` por rede.
// onMudou: recarrega as situações; onNotas: recarrega as notas.
export default function PainelSincronizacaoNf({ rede, situacaoSync, resumo, onEscolherRede, onMudou, onNotas, onCombustivel, onToast }) {
  const [sincronizando, setSincronizando] = useState(null); // id da rede sincronizando
  const [avisoSync, setAvisoSync] = useState(null);         // { tipo: 'ok'|'erro', texto }
  const [verSemEmpresa, setVerSemEmpresa] = useState(false);
  const [regras, setRegras] = useState(null);
  const [salvandoRegras, setSalvandoRegras] = useState(false);
  const [verCombustivel, setVerCombustivel] = useState(false);

  useEffect(() => {
    if (!rede) return undefined;
    let vivo = true;
    nfService.obterRegras(rede).then(r => { if (vivo) setRegras(r); }).catch(() => { if (vivo) setRegras(null); });
    return () => { vivo = false; };
  }, [rede]);

  const sincronizarRede = async (alvo) => {
    const id = alvo.chaveApiId || alvo.asRedeId;
    setSincronizando(id);
    setAvisoSync(null);
    try {
      const r = await nfService.sincronizar(alvo);
      setAvisoSync({ tipo: 'ok', texto: r.mensagem || 'Sincronizado' });
      await Promise.all([onNotas(), onMudou()]);
    } catch (err) {
      setAvisoSync({ tipo: 'erro', texto: err.message || 'Falha ao sincronizar' });
      onMudou();
    } finally { setSincronizando(null); }
  };

  const alternarAutomatico = async () => {
    if (!rede) return;
    try {
      await nfService.definirSyncAutomatico({ ...rede, ligado: !situacaoSync?.automatico });
      await onMudou();
    } catch (err) {
      setAvisoSync({ tipo: 'erro', texto: err.message || 'Falha ao alterar a sincronização automática' });
    }
  };

  const alternarRegra = async (campo) => {
    if (!rede || !regras) return;
    const nova = { ...regras, [campo]: !regras[campo] };
    setSalvandoRegras(true);
    try {
      await nfService.salvarRegras({
        ...rede,
        travarItensIncompletos: nova.travar_itens_incompletos,
        exigirProdutoErp: nova.exigir_produto_erp,
        conferenciaXml: nova.conferencia_xml,
        cienciaAutomatica: nova.ciencia_automatica,
      });
      setRegras(await nfService.obterRegras(rede));
    } catch (err) {
      setAvisoSync({ tipo: 'erro', texto: err.message || 'Falha ao salvar as regras' });
    } finally { setSalvandoRegras(false); }
  };

  const semEmpresa = Array.isArray(situacaoSync?.nao_atribuidas) ? situacaoSync.nao_atribuidas : [];

  return (
    <>
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-white/10 mb-4 px-4 py-3">
      {rede ? (
        <>
          <div className="flex items-center gap-3 flex-wrap text-[12.5px]">
            <CloudDownload className="h-4 w-4 text-blue-500 flex-shrink-0" />
            <div className="flex-1 min-w-[220px] text-gray-700 dark:text-gray-300">
              {situacaoSync?.ultimo_sync_em ? (
                <>
                  Última sincronização: <strong>{fmtDataHora(situacaoSync.ultimo_sync_em)}</strong>
                  {situacaoSync.ultimo_ok === false
                    ? <span className="text-rose-600 dark:text-rose-400"> · falhou: {situacaoSync.mensagem}</span>
                    : situacaoSync.mensagem && <span className="text-gray-500 dark:text-gray-400"> · {situacaoSync.mensagem}</span>}
                </>
              ) : <span className="text-gray-500 dark:text-gray-400">Esta rede ainda não foi sincronizada pelo servidor.</span>}
            </div>
            <label className="inline-flex items-center gap-2 text-[12px] text-gray-600 dark:text-gray-300 cursor-pointer select-none"
              title="Busca as notas no ERP de hora em hora (06h–22h)">
              <input type="checkbox" checked={!!situacaoSync?.automatico} onChange={alternarAutomatico}
                className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
              Automática (de hora em hora)
            </label>
            <button onClick={() => sincronizarRede(rede)} disabled={!!sincronizando}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 text-white px-3 py-1.5 text-[12px] font-semibold hover:bg-blue-700 disabled:opacity-50">
              <RefreshCw className={`h-3.5 w-3.5 ${sincronizando ? 'animate-spin' : ''}`} />
              {sincronizando ? 'Sincronizando…' : 'Sincronizar agora'}
            </button>
          </div>

          {regras && (
            <div className="mt-2 pt-2 border-t border-gray-100 dark:border-white/10 flex items-center gap-x-5 gap-y-1.5 flex-wrap text-[12px] text-gray-600 dark:text-gray-300">
              <span className="inline-flex items-center gap-1.5 font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider text-[10px]">
                <ShieldCheck className="h-3.5 w-3.5" /> Regras da rede
              </span>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none"
                title="O cliente informa quantos itens a nota tem e só envia com todos conferidos">
                <input type="checkbox" checked={!!regras.travar_itens_incompletos} disabled={salvandoRegras}
                  onChange={() => alternarRegra('travar_itens_incompletos')}
                  className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                Só enviar com todos os itens conferidos
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none"
                title="Item de estoque precisa do código do ERP; o que não está no catálogo vai como Produto novo">
                <input type="checkbox" checked={!!regras.exigir_produto_erp} disabled={salvandoRegras}
                  onChange={() => alternarRegra('exigir_produto_erp')}
                  className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                Só produto do catálogo do ERP
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none"
                title="O cliente confere pela lista de itens do XML (sem ver a quantidade) e só envia com tudo conferido ou marcado como Não veio">
                <input type="checkbox" checked={!!regras.conferencia_xml} disabled={salvandoRegras}
                  onChange={() => alternarRegra('conferencia_xml')}
                  className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                Conferência pelo XML
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none"
                title="Depois de cada sincronização, dá a Ciência da Operação na SEFAZ das notas novas (até 10 dias), se a CCI tiver o certificado A1 da empresa">
                <input type="checkbox" checked={!!regras.ciencia_automatica} disabled={salvandoRegras}
                  onChange={() => alternarRegra('ciencia_automatica')}
                  className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                Ciência automática na SEFAZ
              </label>
              <button onClick={() => setVerCombustivel(true)}
                className="inline-flex items-center gap-1.5 text-blue-700 dark:text-blue-300 hover:underline"
                title="Distribuidoras de combustível da rede: as notas delas têm prazo de manifestação de 20/35 dias">
                <Fuel className="h-3.5 w-3.5" /> Fornecedores de combustível
              </button>
              {regras.atualizado_por_nome && (
                <span className="text-[11px] text-gray-400">alterado por {regras.atualizado_por_nome} em {fmtDataHora(regras.atualizado_em)}</span>
              )}
            </div>
          )}

          {semEmpresa.length > 0 && (
            <div className="mt-2 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 px-3 py-2 text-[12px] text-amber-800 dark:text-amber-300">
              <button onClick={() => setVerSemEmpresa(v => !v)} className="inline-flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                {semEmpresa.length} nota(s) do ERP sem empresa correspondente no portal
                {verSemEmpresa ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              <p className="mt-0.5 text-amber-700/90 dark:text-amber-300/80">
                Confira o CNPJ (ou o código) da empresa no cadastro do cliente — sem ele a nota não entra na fila.
              </p>
              {verSemEmpresa && (
                <ul className="mt-2 space-y-1 max-h-56 overflow-y-auto">
                  {semEmpresa.map(n => (
                    <li key={n.chave} className="flex flex-wrap gap-x-3 font-mono text-[11px]">
                      <span>{fmtData(n.data_emissao)}</span>
                      <span className="font-sans">{n.emitente || '—'}</span>
                      <span>{formatCurrency(n.valor)}</span>
                      <span className="font-sans text-amber-700 dark:text-amber-400">
                        empresa no ERP: {n.empresa_nome || '—'} · cód {n.empresa_codigo ?? '—'} · CNPJ {n.empresa_cnpj || '—'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <p className="flex items-center gap-3 flex-wrap text-[12.5px] text-gray-700 dark:text-gray-300">
              <CloudDownload className="h-4 w-4 text-blue-500 flex-shrink-0" />
              <span>
                <strong>{resumo.automaticas}</strong> rede(s) automática(s)
                {resumo.ultima && <> · última às <strong>{fmtDataHora(resumo.ultima)}</strong></>}
                {resumo.semEmpresa > 0 && <span className="text-amber-700 dark:text-amber-400"> · {resumo.semEmpresa} nota(s) sem empresa</span>}
              </span>
            </p>
            <div className="overflow-x-auto">
            <table className="mt-2 w-full text-[12px]">
              <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                {resumo.lista.map(s => (
                  <tr key={s.id}>
                    <td className="py-1.5 pr-3">
                      <button onClick={() => onEscolherRede(s.chave)} className="font-medium text-gray-800 dark:text-gray-200 hover:text-blue-600">{s.nome}</button>
                      {!s.automatico && <span className="ml-2 text-[10.5px] text-gray-400">manual</span>}
                    </td>
                    <td className="py-1.5 pr-3 font-mono text-gray-600 dark:text-gray-400 whitespace-nowrap">{fmtDataHora(s.ultimo_sync_em)}</td>
                    <td className={`py-1.5 pr-3 ${s.ultimo_ok === false ? 'text-rose-600 dark:text-rose-400' : 'text-gray-500 dark:text-gray-400'}`}>
                      {s.ultimo_ok === false ? 'falhou: ' : ''}{s.mensagem || (s.ultimo_sync_em ? '' : 'ainda não sincronizada')}
                    </td>
                    <td className="py-1.5 text-right">
                      <button onClick={() => sincronizarRede(s.rede)} disabled={!!sincronizando}
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold disabled:opacity-50">
                        <RefreshCw className={`h-3 w-3 ${sincronizando === (s.chave_api_id || s.as_rede_id) ? 'animate-spin' : ''}`} /> Sincronizar
                      </button>
                    </td>
                  </tr>
                ))}
                {resumo.lista.length === 0 && (
                  <tr><td className="py-2 text-gray-500">Nenhuma rede sincronizada ainda. Escolha uma rede para sincronizar e ligar a automática.</td></tr>
                )}
              </tbody>
            </table>
            </div>
        </>
      )}
      {avisoSync && (
        <p className={`mt-2 text-[12px] ${avisoSync.tipo === 'erro' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
          {avisoSync.texto}
        </p>
      )}
    </div>
      {rede && (
        <ModalFornecedoresCombustivel open={verCombustivel} onToast={onToast}
          onClose={() => { setVerCombustivel(false); onCombustivel(); }}
          rede={{ chaveApiId: rede.chaveApiId || null, asRedeId: rede.asRedeId || null }} />
      )}
    </>
  );
}
