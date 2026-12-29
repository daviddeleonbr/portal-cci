// "Certificados A1" em Cadastros › Clientes (D44): a situação de todas as redes de
// uma vez. Clicar na rede abre a aba "Certificados A1" dela, onde se envia, renova e
// remove (PainelCertificadosRede). Aqui ficam só os certificados que não são de
// nenhuma empresa cadastrada (ex.: rede excluída) e o registro de uso geral (D35).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, History, Loader2, Trash2, RefreshCw } from 'lucide-react';
import Modal from '../ui/Modal';
import RegistroUsoCertificado from './RegistroUsoCertificado';
import * as nfService from '../../services/notaManifestacaoService';
import { formatarCnpj } from '../../utils/nfCertificadoUso';
import { resumoPorRede } from '../../utils/nfCertificados';

const Selo = ({ n, texto, cor }) => (n > 0 ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${cor}`}>{n} {texto}</span> : null);

export default function ModalResumoCertificados({ open, onClose, clientes, redesAutosystem, onAbrirRede, podeRemover, onToast }) {
  const [certificados, setCertificados] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [falhou, setFalhou] = useState(false);
  const [registro, setRegistro] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true); setFalhou(false);
    try {
      setCertificados(await nfService.listarCertificados());
    } catch (err) {
      setFalhou(true);
      onToast?.({ tipo: 'error', mensagem: err.message });
    } finally { setCarregando(false); }
  }, [onToast]);

  useEffect(() => { if (open) carregar(); }, [open, carregar]);

  const fechar = () => { setRegistro(false); onClose(); };

  const { redes, orfaos } = useMemo(() => resumoPorRede(clientes, redesAutosystem, certificados), [clientes, redesAutosystem, certificados]);

  const remover = async (c) => {
    if (!confirm(`Remover o certificado de ${c.titular || formatarCnpj(c.cnpj)}?`)) return;
    try {
      await nfService.excluirCertificado(c.raiz);
      await carregar();
    } catch (err) { onToast?.({ tipo: 'error', mensagem: err.message }); }
  };

  return (
    <Modal open={open} onClose={fechar} title={registro ? 'Registro de uso dos certificados' : 'Certificados A1 por rede'} size={registro ? 'xxl' : 'lg'}>
      {registro ? (
        <RegistroUsoCertificado certificados={certificados} onVoltar={() => setRegistro(false)} onToast={onToast} />
      ) : carregando ? (
        <div className="py-10 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-blue-600" /></div>
      ) : falhou ? (
        <div className="py-8 text-center space-y-3">
          <p className="text-sm text-gray-600 dark:text-gray-300">Não foi possível carregar os certificados.</p>
          <button onClick={carregar} className="inline-flex items-center gap-1.5 text-sm text-blue-700 dark:text-blue-300 hover:underline"><RefreshCw className="h-4 w-4" /> Tentar de novo</button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-300">Clique na rede para enviar, renovar ou ver os certificados das empresas dela.</p>
          <ul className="divide-y divide-gray-100 dark:divide-white/10 rounded-lg border border-gray-100 dark:border-white/10">
            {redes.map(r => {
              const n = r.contagem;
              return (
                <li key={r.id || 'sem-rede'}>
                  <button onClick={() => onAbrirRede(r.id)} disabled={!r.id} title={r.id ? undefined : 'Vincule a empresa a uma rede para enviar o certificado'}
                    className="w-full px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-left enabled:hover:bg-gray-50 dark:enabled:hover:bg-white/[0.04]">
                    <span className="flex-1 min-w-[140px]">
                      <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{r.nome}</span>
                      <span className="block text-[11.5px] text-gray-500 dark:text-gray-400">{n.total - n.sem} de {n.total} CNPJ{n.total === 1 ? '' : 's'} com certificado</span>
                    </span>
                    <Selo n={n.vencido} texto={n.vencido === 1 ? 'vencido' : 'vencidos'} cor="bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" />
                    <Selo n={n.vencendo} texto="vencendo" cor="bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" />
                    <Selo n={n.valido} texto={n.valido === 1 ? 'válido' : 'válidos'} cor="bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" />
                    {r.id && <ChevronRight className="h-4 w-4 text-gray-400" />}
                  </button>
                </li>
              );
            })}
          </ul>

          {orfaos.length > 0 && (
            <div>
              <p className="text-[12.5px] font-medium text-gray-900 dark:text-gray-100 mb-1">Sem empresa no cadastro</p>
              <ul className="divide-y divide-gray-100 dark:divide-white/10 rounded-lg border border-gray-100 dark:border-white/10">
                {orfaos.map(c => (
                  <li key={c.raiz} className="px-3 py-2 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-gray-900 dark:text-gray-100">{c.titular || '—'}</p>
                      <p className="text-[11.5px] text-gray-500 dark:text-gray-400">{formatarCnpj(c.cnpj)} · validade {new Date(c.validade).toLocaleDateString('pt-BR')}</p>
                    </div>
                    {podeRemover && (
                      <button onClick={() => remover(c)} aria-label={`Remover certificado de ${c.titular || c.raiz}`} title="Remover"
                        className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"><Trash2 className="h-4 w-4" /></button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button onClick={() => setRegistro(true)} className="inline-flex items-center gap-1.5 text-sm text-blue-700 dark:text-blue-300 hover:underline">
            <History className="h-4 w-4" /> Registro de uso de todos os certificados
          </button>
        </div>
      )}
    </Modal>
  );
}
