// Registro de uso do certificado A1 (migration 267, DECISIONS D35). Mostrado
// na aba "Certificados A1" da rede (só as raízes dela) e no resumo de todas as redes: cada uso do certificado pelo portal (Ciência,
// Confirmação, XML, NFS-e) e o cadastro/remoção, com data, hora, usuário,
// finalidade e resultado. Exporta em CSV e PDF — é o registro que o contrato
// promete entregar ao cliente quando ele pedir.

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, FileDown, Loader2 } from 'lucide-react';
import * as nfService from '../../services/notaManifestacaoService';
import {
  FINALIDADES_USO, linhasUso, csvUso, COLUNAS_USO, formatarCnpj, dataHoraBrasilia,
} from '../../utils/nfCertificadoUso';

const hojeBR = (deslocDias = 0) => {
  const d = new Date(Date.now() + deslocDias * 864e5);
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
};

function baixarArquivo(conteudo, nome, tipo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const COR_RESULTADO = {
  ok: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  recusado: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
  erro: 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300',
};

// raizes: limita o registro às raízes de uma rede (inclui certificado já removido); null = todas.
export default function RegistroUsoCertificado({ certificados = [], raizInicial = '', raizes = null, onVoltar, onToast }) {
  const [raiz, setRaiz] = useState(raizInicial);
  const [finalidade, setFinalidade] = useState('');
  const [de, setDe] = useState(hojeBR(-29));
  const [ate, setAte] = useState(hojeBR());
  const [carregando, setCarregando] = useState(false);
  const [dados, setDados] = useState({ registros: [], nomes: new Map() });

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setDados(await nfService.listarUsoCertificado({ raiz, raizes, finalidade, de, ate }));
    } catch (err) {
      onToast?.({ tipo: 'error', mensagem: err.message });
      setDados({ registros: [], nomes: new Map() });
    } finally { setCarregando(false); }
  }, [raiz, raizes, finalidade, de, ate, onToast]);

  useEffect(() => { carregar(); }, [carregar]);

  const linhas = linhasUso(dados.registros, dados.nomes);
  const cert = certificados.find(c => c.raiz === raiz);
  const titulo = cert ? `${cert.titular || 'Certificado'} · raiz ${cert.raiz}` : raiz ? `Raiz ${raiz}` : raizes ? 'Todos os certificados da rede' : 'Todas as raízes';
  const nomeArquivo = (ext) => `registro-uso-certificado-${raiz || (raizes ? 'rede' : 'todas')}-${de}-a-${ate}.${ext}`;
  const periodo = `${de.split('-').reverse().join('/')} a ${ate.split('-').reverse().join('/')}`;

  const exportarCsv = () => baixarArquivo(csvUso(dados.registros, dados.nomes), nomeArquivo('csv'), 'text/csv;charset=utf-8');

  const exportarPdf = async () => {
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(13);
    doc.text('Registro de uso do certificado digital A1', 40, 36);
    doc.setFontSize(9);
    doc.text(`${titulo}${cert ? ` · ${formatarCnpj(cert.cnpj)}` : ''} · período ${periodo} · ${linhas.length} uso(s) · gerado em ${dataHoraBrasilia(new Date().toISOString())} (Brasília)`, 40, 52);
    const cols = COLUNAS_USO.filter(c => c.campo !== 'raiz' || !raiz);
    autoTable(doc, {
      startY: 62,
      styles: { fontSize: 7, cellPadding: 3, overflow: 'linebreak' },
      headStyles: { fillColor: [14, 118, 109] },
      head: [cols.map(c => c.titulo)],
      body: linhas.map(l => cols.map(c => l[c.campo])),
      columnStyles: { [cols.findIndex(c => c.campo === 'chave')]: { cellWidth: 92 } },
    });
    doc.save(nomeArquivo('pdf'));
  };

  const inp = 'h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-sm';
  const btn = 'inline-flex items-center gap-1.5 h-9 rounded-lg border border-gray-200 dark:border-white/10 px-3 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04] disabled:opacity-50';

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <button onClick={onVoltar} className={btn} aria-label="Voltar aos certificados"><ArrowLeft className="h-4 w-4" /> Certificados</button>
        <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{titulo}</p>
      </div>
      <p className="text-[12.5px] text-gray-600 dark:text-gray-300">
        Cada vez que o portal usa o certificado, o uso fica registrado aqui com data, hora, usuário, finalidade e resultado.
        O registro não pode ser alterado nem apagado.
      </p>

      <div className="flex flex-wrap items-end gap-2">
        <label className="text-[11px] text-gray-500 dark:text-gray-400 flex flex-col gap-1">Certificado
          <select value={raiz} onChange={e => setRaiz(e.target.value)} className={inp}>
            <option value="">{raizes ? 'Todos da rede' : 'Todas as raízes'}</option>
            {raiz && !cert && <option value={raiz}>Raiz {raiz}</option>}
            {certificados.map(c => <option key={c.raiz} value={c.raiz}>{c.titular || c.raiz} · {c.raiz}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-gray-500 dark:text-gray-400 flex flex-col gap-1">Finalidade
          <select value={finalidade} onChange={e => setFinalidade(e.target.value)} className={inp}>
            <option value="">Todas</option>
            {Object.entries(FINALIDADES_USO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-gray-500 dark:text-gray-400 flex flex-col gap-1">De
          <input type="date" value={de} max={ate} onChange={e => setDe(e.target.value)} className={inp} />
        </label>
        <label className="text-[11px] text-gray-500 dark:text-gray-400 flex flex-col gap-1">Até
          <input type="date" value={ate} min={de} onChange={e => setAte(e.target.value)} className={inp} />
        </label>
        <div className="flex gap-2 ml-auto">
          <button onClick={exportarCsv} disabled={!linhas.length} className={btn} title="Exportar em CSV (Excel)"><FileDown className="h-4 w-4" /> CSV</button>
          <button onClick={exportarPdf} disabled={!linhas.length} className={btn} title="Exportar em PDF"><FileDown className="h-4 w-4" /> PDF</button>
        </div>
      </div>

      {carregando ? (
        <div className="py-8 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-blue-600" /></div>
      ) : linhas.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 italic py-4">Nenhum uso do certificado no período.</p>
      ) : (
        <>
          <p className="text-[11.5px] text-gray-500 dark:text-gray-400">{linhas.length} uso(s) no período · horário de Brasília</p>
          <div className="max-h-[55vh] overflow-auto rounded-lg border border-gray-100 dark:border-white/10">
            <table className="w-full text-[12px]">
              <thead className="sticky top-0 bg-gray-50 dark:bg-slate-800 text-gray-500 dark:text-gray-400">
                <tr className="text-left">
                  <th className="px-2 py-2 font-medium">Data e hora</th>
                  <th className="px-2 py-2 font-medium">Finalidade</th>
                  <th className="px-2 py-2 font-medium">Empresa</th>
                  <th className="px-2 py-2 font-medium">Usuário</th>
                  <th className="px-2 py-2 font-medium">Resultado</th>
                  <th className="px-2 py-2 font-medium">Detalhe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/10 text-gray-800 dark:text-gray-200">
                {linhas.map(l => (
                  <tr key={l.id} className="align-top">
                    <td className="px-2 py-1.5 whitespace-nowrap font-mono text-[11.5px]">{l.data_hora}</td>
                    <td className="px-2 py-1.5">{l.finalidade}</td>
                    <td className="px-2 py-1.5">
                      <div>{l.empresa || '—'}</div>
                      {l.cnpj && <div className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">{l.cnpj}</div>}
                    </td>
                    <td className="px-2 py-1.5">{l.usuario}</td>
                    <td className="px-2 py-1.5">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${COR_RESULTADO[l.resultado_codigo] || ''}`}>{l.resultado}</span>
                    </td>
                    <td className="px-2 py-1.5 text-gray-600 dark:text-gray-300">
                      <div className="break-words">{l.detalhe}</div>
                      {l.chave && <div className="text-[10.5px] text-gray-400 font-mono break-all">{l.chave}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
