// Fornecedores de combustível da rede (migration 269, DECISIONS D37). As notas
// desses fornecedores têm o prazo de manifestação do Anexo II do Ajuste SINIEF
// 7/2005: 20 dias (interna) ou 35 (interestadual), em vez dos 90 gerais — e o
// alerta de 5 dias antes usa esse prazo. O portal não recebe os itens da nota,
// por isso a distribuidora é marcada aqui pela CCI (raiz de CNPJ).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Fuel, Loader2, Plus, Trash2, Search } from 'lucide-react';
import Modal from '../ui/Modal';
import * as nfService from '../../services/notaManifestacaoService';
import { pareceDistribuidora } from '../../utils/nfManifestacao';

const fmtRaiz = (r) => String(r || '').replace(/^(\d{2})(\d{3})(\d{3})$/, '$1.$2.$3');

export default function ModalFornecedoresCombustivel({ open, onClose, rede, onToast }) {
  const [marcados, setMarcados] = useState([]);
  const [daRede, setDaRede] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(null);
  const [busca, setBusca] = useState('');
  const [cnpjManual, setCnpjManual] = useState('');
  const [nomeManual, setNomeManual] = useState('');

  const carregar = useCallback(async () => {
    if (!rede) return;
    setCarregando(true);
    try {
      const [m, d] = await Promise.all([nfService.listarFornecedoresCombustivel(rede), nfService.listarFornecedoresDaRede(rede)]);
      setMarcados(m); setDaRede(d);
    } catch (err) {
      onToast?.({ tipo: 'error', mensagem: err.message });
    } finally { setCarregando(false); }
  }, [rede, onToast]);

  useEffect(() => { if (open) carregar(); }, [open, carregar]);

  const raizesMarcadas = useMemo(() => new Set(marcados.map(m => m.cnpj_raiz)), [marcados]);

  const candidatos = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return daRede
      .filter(f => !raizesMarcadas.has(f.cnpj_raiz))
      .filter(f => !t || f.nome.toLowerCase().includes(t) || f.cnpj.includes(t.replace(/\D/g, '') || '§'))
      .sort((a, b) => Number(pareceDistribuidora(b.nome)) - Number(pareceDistribuidora(a.nome)) || b.notas - a.notas);
  }, [daRede, raizesMarcadas, busca]);

  const salvar = async ({ cnpj, nome, incluir }) => {
    setSalvando(cnpj);
    try {
      await nfService.salvarFornecedorCombustivel({ ...rede, cnpj, nome, incluir });
      setMarcados(await nfService.listarFornecedoresCombustivel(rede));
    } catch (err) {
      onToast?.({ tipo: 'error', mensagem: err.message });
    } finally { setSalvando(null); }
  };

  const incluirManual = async () => {
    const cnpj = cnpjManual.replace(/\D/g, '');
    if (cnpj.length < 8) { onToast?.({ tipo: 'error', mensagem: 'Informe o CNPJ (ao menos os 8 primeiros dígitos).' }); return; }
    await salvar({ cnpj, nome: nomeManual, incluir: true });
    setCnpjManual(''); setNomeManual('');
  };

  const inp = 'h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-sm';

  return (
    <Modal open={open} onClose={onClose} title="Fornecedores de combustível" size="lg">
      <div className="space-y-4">
        <p className="text-sm text-gray-600 dark:text-gray-300">
          As notas das distribuidoras marcadas aqui têm o prazo de manifestação do combustível: <strong>20 dias</strong> quando
          a distribuidora é do mesmo estado da empresa e <strong>35 dias</strong> quando é de outro estado (em vez dos 90 dias gerais).
          O alerta de 5 dias antes passa a usar esse prazo. Vale para todas as empresas da rede.
        </p>

        {carregando ? (
          <div className="py-6 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-blue-600" /></div>
        ) : (
          <>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1.5">Marcados ({marcados.length})</p>
              {marcados.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400 italic">Nenhuma distribuidora marcada. Todas as notas usam o prazo de 90 dias.</p>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-white/10 rounded-lg border border-gray-100 dark:border-white/10">
                  {marcados.map(m => (
                    <li key={m.cnpj_raiz} className="px-3 py-2 flex items-center gap-3">
                      <Fuel className="h-4 w-4 text-amber-500 flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-900 dark:text-gray-100 truncate">{m.nome || '—'}</p>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">raiz {fmtRaiz(m.cnpj_raiz)}{m.criado_por_nome ? ` · por ${m.criado_por_nome}` : ''}</p>
                      </div>
                      <button onClick={() => salvar({ cnpj: m.cnpj_raiz, nome: m.nome, incluir: false })} disabled={salvando === m.cnpj_raiz}
                        className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:opacity-50" aria-label="Remover distribuidora">
                        {salvando === m.cnpj_raiz ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 flex-1">Fornecedores das notas da rede (último ano)</p>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2 top-1/2 -translate-y-1/2" />
                  <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar nome ou CNPJ" className={`${inp} pl-7 w-52`} />
                </div>
              </div>
              {candidatos.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400 italic">Nenhum fornecedor para mostrar.</p>
              ) : (
                <ul className="max-h-64 overflow-auto divide-y divide-gray-100 dark:divide-white/10 rounded-lg border border-gray-100 dark:border-white/10">
                  {candidatos.slice(0, 200).map(f => {
                    const sugerido = pareceDistribuidora(f.nome);
                    return (
                      <li key={f.cnpj_raiz} className="px-3 py-2 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-gray-900 dark:text-gray-100 truncate">
                            {f.nome || '—'}
                            {sugerido && <span className="ml-2 inline-block rounded-full bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[10.5px] font-semibold">parece distribuidora</span>}
                          </p>
                          <p className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">raiz {fmtRaiz(f.cnpj_raiz)} · {f.notas} nota(s)</p>
                        </div>
                        <button onClick={() => salvar({ cnpj: f.cnpj, nome: f.nome, incluir: true })} disabled={salvando === f.cnpj}
                          className="inline-flex items-center gap-1 h-8 rounded-lg border border-gray-200 dark:border-white/10 px-2.5 text-[12px] text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04] disabled:opacity-50">
                          {salvando === f.cnpj ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Marcar
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-gray-200 dark:border-white/10 p-3 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Incluir pelo CNPJ</p>
              <div className="flex flex-wrap items-center gap-2">
                <input value={cnpjManual} onChange={e => setCnpjManual(e.target.value)} placeholder="CNPJ da distribuidora" className={`${inp} w-48`} />
                <input value={nomeManual} onChange={e => setNomeManual(e.target.value)} placeholder="Nome (opcional)" className={`${inp} flex-1 min-w-[160px]`} />
                <button onClick={incluirManual} disabled={!!salvando}
                  className="inline-flex items-center gap-1.5 h-9 rounded-lg bg-blue-600 text-white px-4 text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
                  <Plus className="h-4 w-4" /> Incluir
                </button>
              </div>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">Vale a raiz do CNPJ (8 primeiros dígitos): matriz e filiais da distribuidora.</p>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
