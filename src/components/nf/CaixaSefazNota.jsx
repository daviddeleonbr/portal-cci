// Quadro da SEFAZ no detalhe da nota (CCI) — Fase 4. Mostra o que o portal já
// fez (Ciência / Confirmação da Operação, protocolo, última recusa) e os botões.
// A Ciência só vale até 10 dias da emissão; depois, a Confirmação (até 180 dias).

import { useState } from 'react';
import { Landmark, Loader2, CheckCircle2 } from 'lucide-react';
import * as nfService from '../../services/notaManifestacaoService';

const fmt = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
const diasDesde = (data) => (data ? Math.floor((Date.now() - new Date(`${String(data).slice(0, 10)}T12:00:00-03:00`).getTime()) / 864e5) : null);

export default function CaixaSefazNota({ nota, sefaz, temCertificado, onAtualizar, onToast }) {
  const [ocupado, setOcupado] = useState(null);
  const dias = diasDesde(nota.data_emissao);
  const cienciaNoPrazo = dias == null || dias <= 10;

  const executar = async (tipo) => {
    setOcupado(tipo);
    try {
      const r = tipo === 'ciencia' ? await nfService.darCiencia(nota.id) : await nfService.darConfirmacao(nota.id);
      if (r?.prazo_vencido) onToast?.({ tipo: 'error', mensagem: r.motivo });
      else onToast?.({ tipo: 'success', mensagem: `${tipo === 'ciencia' ? 'Ciência' : 'Confirmação da Operação'} registrada na SEFAZ${r?.ja_tinha ? ' (já existia)' : ''}.` });
      await onAtualizar?.();
    } catch (err) {
      onToast?.({ tipo: 'error', mensagem: err.message });
    } finally { setOcupado(null); }
  };

  const btn = 'inline-flex items-center gap-1.5 rounded-lg border border-blue-300 dark:border-blue-500/40 bg-white dark:bg-slate-900 px-3 py-1.5 text-[12px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-500/10 disabled:opacity-50';

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200/60 dark:border-white/10 shadow-sm p-4 sm:p-5">
      <div className="flex items-center gap-2 flex-wrap">
        <Landmark className="h-4 w-4 text-gray-400" />
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">SEFAZ (manifestação do destinatário)</p>
        {dias != null && <span className="text-[11px] text-gray-400">· emitida há {dias} dia(s)</span>}
        {ocupado && <Loader2 className="h-4 w-4 animate-spin text-blue-600" />}
      </div>

      <div className="mt-2 space-y-1 text-[12.5px] text-gray-700 dark:text-gray-300">
        {sefaz?.ciencia_em && (
          <p className="flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-emerald-500" />
            Ciência da Operação em {fmt(sefaz.ciencia_em)}{sefaz.ciencia_protocolo ? ` · protocolo ${sefaz.ciencia_protocolo}` : ''}{sefaz.ciencia_automatica ? ' (automática)' : ''}
          </p>
        )}
        {sefaz?.confirmacao_em && (
          <p className="flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-emerald-500" />
            Confirmação da Operação em {fmt(sefaz.confirmacao_em)}{sefaz.confirmacao_protocolo ? ` · protocolo ${sefaz.confirmacao_protocolo}` : ''}
          </p>
        )}
        {sefaz?.recusa && <p className="text-rose-600 dark:text-rose-400">Última recusa da SEFAZ: {sefaz.recusa}</p>}
        {sefaz?.consulta_em && <p className="text-gray-500 dark:text-gray-400">Última consulta do XML: {fmt(sefaz.consulta_em)} — {sefaz.consulta_resultado}</p>}
        {!temCertificado && (
          <p className="text-gray-500 dark:text-gray-400">A CCI não tem o certificado digital desta empresa (envie em Cadastros › Clientes › Editar rede › Certificados A1).</p>
        )}
      </div>

      {temCertificado && !sefaz?.confirmacao_em && (
        <div className="mt-3 flex gap-2 flex-wrap">
          {!sefaz?.ciencia_em && cienciaNoPrazo && (
            <button className={btn} disabled={!!ocupado} onClick={() => executar('ciencia')}
              title="Avisa a SEFAZ que a empresa conhece a nota; libera o XML completo">
              Dar Ciência da Operação
            </button>
          )}
          <button className={btn} disabled={!!ocupado}
            onClick={() => { if (confirm('Confirmar a operação na SEFAZ? Isso declara que a mercadoria foi recebida e não pode ser desfeito.')) executar('confirmacao'); }}
            title="Declara que a mercadoria chegou (até 180 dias da emissão)">
            Confirmar a operação
          </button>
        </div>
      )}
    </div>
  );
}
