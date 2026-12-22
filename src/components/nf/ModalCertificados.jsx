// Certificados digitais A1 das empresas (Fase 4, migration 264). Um por raiz de
// CNPJ (vale para a matriz e as filiais). O arquivo e a senha vão para o Vault no
// servidor (Edge nf-sefaz) e nunca voltam ao navegador. Admin N2 ou N3 envia; só N3 remove.
// "Registro de uso" mostra cada uso do certificado (migration 267, D35).

import { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldCheck, Upload, Trash2, Loader2, AlertTriangle, History } from 'lucide-react';
import Modal from '../ui/Modal';
import RegistroUsoCertificado from './RegistroUsoCertificado';
import * as nfService from '../../services/notaManifestacaoService';

const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];
const fmtCnpj = (c) => String(c || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

export default function ModalCertificados({ open, onClose, podeIncluir, podeRemover, onToast }) {
  const [lista, setLista] = useState([]);
  const [ponte, setPonte] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [arquivo, setArquivo] = useState(null);
  const [senha, setSenha] = useState('');
  const [uf, setUf] = useState('ES');
  const [registro, setRegistro] = useState(null);   // null = lista; string = raiz ('' = todas)
  const arquivoRef = useRef(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const [l, st] = await Promise.all([nfService.listarCertificados(), nfService.statusSefaz().catch(() => null)]);
      setLista(l);
      setPonte(st?.ponte ?? null);
    } catch (err) {
      onToast?.({ tipo: 'error', mensagem: err.message });
    } finally { setCarregando(false); }
  }, [onToast]);

  useEffect(() => { if (open) { setRegistro(null); carregar(); } }, [open, carregar]);

  const enviar = async () => {
    setSalvando(true);
    try {
      const r = await nfService.salvarCertificado({ file: arquivo, senha, uf });
      onToast?.({ tipo: 'success', mensagem: `Certificado de ${r.titular} (${fmtCnpj(r.cnpj)}) salvo.` });
      setArquivo(null); setSenha('');
      await carregar();
    } catch (err) {
      onToast?.({ tipo: 'error', mensagem: err.message });
    } finally { setSalvando(false); }
  };

  const remover = async (c) => {
    if (!confirm(`Remover o certificado de ${c.titular || fmtCnpj(c.cnpj)}? A CCI deixa de manifestar e baixar XML na SEFAZ para essa raiz.`)) return;
    try {
      await nfService.excluirCertificado(c.raiz);
      await carregar();
    } catch (err) { onToast?.({ tipo: 'error', mensagem: err.message }); }
  };

  const inp = 'h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-sm';

  return (
    <Modal open={open} onClose={onClose} title={registro !== null ? 'Registro de uso do certificado' : 'Certificados digitais (A1)'} size={registro !== null ? 'xxl' : 'lg'}>
      {registro !== null ? (
        <RegistroUsoCertificado certificados={lista} raizInicial={registro} onVoltar={() => setRegistro(null)} onToast={onToast} />
      ) : (
      <div className="space-y-4">
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Com o certificado A1 da empresa, a CCI dá a <strong>Ciência</strong> e a <strong>Confirmação da Operação</strong> na SEFAZ
          e baixa o XML completo das notas. Um certificado vale para a matriz e as filiais (mesma raiz de CNPJ).
        </p>
        {ponte === false && (
          <p className="rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 px-3 py-2 text-[12.5px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
            A ligação com a SEFAZ ainda não foi configurada no servidor (SEFAZ_PONTE_URL / SEFAZ_PONTE_SEGREDO).
          </p>
        )}

        {carregando ? (
          <div className="py-6 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-blue-600" /></div>
        ) : lista.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400 italic">Nenhum certificado cadastrado.</p>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-white/10 rounded-lg border border-gray-100 dark:border-white/10">
            {lista.map(c => {
              const vencido = new Date(c.validade).getTime() < Date.now();
              const dias = Math.ceil((new Date(c.validade).getTime() - Date.now()) / 864e5);
              return (
                <li key={c.raiz} className="px-3 py-2.5 flex items-center gap-3">
                  <ShieldCheck className={`h-5 w-5 flex-shrink-0 ${vencido ? 'text-rose-500' : dias <= 30 ? 'text-amber-500' : 'text-emerald-500'}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{c.titular || '—'}</p>
                    <p className="text-[11.5px] text-gray-500 dark:text-gray-400 font-mono">
                      {fmtCnpj(c.cnpj)} · raiz {c.raiz} · {c.uf} ·{' '}
                      <span className={vencido ? 'text-rose-600' : dias <= 30 ? 'text-amber-600' : ''}>
                        {vencido ? 'venceu' : 'vence'} em {new Date(c.validade).toLocaleDateString('pt-BR')}
                      </span>
                    </p>
                  </div>
                  <button onClick={() => setRegistro(c.raiz)} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-white/[0.06]" aria-label="Registro de uso do certificado" title="Registro de uso">
                    <History className="h-4 w-4" />
                  </button>
                  {podeRemover && (
                    <button onClick={() => remover(c)} className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10" aria-label="Remover certificado">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {podeIncluir ? (
          <div className="rounded-lg border border-gray-200 dark:border-white/10 p-3 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Enviar certificado (novo ou renovação)</p>
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => arquivoRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-9 rounded-lg border border-gray-200 dark:border-white/10 px-3 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04]">
                <Upload className="h-4 w-4" /> {arquivo ? arquivo.name : 'Escolher .pfx'}
              </button>
              <input ref={arquivoRef} type="file" accept=".pfx,.p12,application/x-pkcs12" className="hidden"
                onChange={e => { setArquivo(e.target.files?.[0] || null); e.target.value = ''; }} />
              <input type="password" value={senha} onChange={e => setSenha(e.target.value)} placeholder="Senha do certificado"
                autoComplete="new-password" className={`${inp} flex-1 min-w-[160px]`} />
              <select value={uf} onChange={e => setUf(e.target.value)} className={inp} aria-label="UF da empresa" title="UF da empresa (usada na consulta à SEFAZ)">
                {UFS.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
              <button onClick={enviar} disabled={salvando || !arquivo}
                className="inline-flex items-center gap-1.5 h-9 rounded-lg bg-blue-600 text-white px-4 text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
                {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Salvar
              </button>
            </div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">O arquivo e a senha ficam guardados cifrados no servidor e não aparecem mais em nenhuma tela.</p>
          </div>
        ) : (
          <p className="text-[12px] text-gray-500 dark:text-gray-400">Só administrador N2 ou N3 envia certificados.</p>
        )}

        <button onClick={() => setRegistro('')}
          className="inline-flex items-center gap-1.5 text-sm text-blue-700 dark:text-blue-300 hover:underline">
          <History className="h-4 w-4" /> Registro de uso de todos os certificados
        </button>
      </div>
      )}
    </Modal>
  );
}
