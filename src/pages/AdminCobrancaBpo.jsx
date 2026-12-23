// Cobrança do BPO — demonstrativo mensal (migration 272, DECISIONS D38).
// Por empresa e competência: parcela fixa + contas bancárias conciliadas + notas
// lançadas no período de apuração POR USUÁRIO DA CCI (migration 274, D39). A CCI
// identifica quem lançou, confere, tira da cobrança as notas que não contam (com
// motivo), emite (fotografia do cálculo) e exporta o PDF que vai ao cliente.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, FileDown, Receipt, CheckCircle2, Trash2, AlertTriangle, Undo2, Ban, UserSearch, RefreshCw } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Toast from '../components/ui/Toast';
import SeletorRedeBPO from '../components/ui/SeletorRedeBPO';
import SeletorEmpresaBPO from '../components/ui/SeletorEmpresaBPO';
import TermosCobranca from '../components/cobranca/TermosCobranca';
import UsuariosCciRede from '../components/cobranca/UsuariosCciRede';
import * as clientesService from '../services/clientesService';
import * as mapService from '../services/mapeamentoService';
import * as autosystemService from '../services/autosystemService';
import * as cobrancaService from '../services/cobrancaBpoService';
import {
  calcularDemonstrativo, competenciaFechada, periodoDaCompetencia, rotuloCompetencia, rotuloTipoConta, dataBR,
  linhasNotas, COLUNAS_NOTAS, divisaoTitulos,
} from '../utils/cobrancaBpo';
import { baixarPdfDemonstrativo, baixarPdfRelacaoTitulos } from '../utils/cobrancaBpoPdf';
import { paraCsv } from '../utils/nfManifestacao';
import { formatCurrency, formatCNPJ } from '../utils/format';

const hojeBR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const rot = 'mb-1 block text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400';
const cartao = 'rounded-xl border border-gray-200/60 dark:border-white/10 bg-white dark:bg-slate-900 p-4 shadow-sm';
const btn = 'inline-flex items-center gap-1.5 h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04] disabled:opacity-50';
const ABAS = [['demonstrativo', 'Demonstrativo'], ['termos', 'Termos e contas'], ['emitidos', 'Emitidos']];

function baixarArquivo(conteudo, nome, tipo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AdminCobrancaBpo() {
  const [clientes, setClientes] = useState([]);
  const [chaves, setChaves] = useState([]);
  const [redesAS, setRedesAS] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [toast, setToast] = useState(null);

  const [redeSel, setRedeSel] = useState(null);
  const [clienteId, setClienteId] = useState('');
  const [competencia, setCompetencia] = useState(() => competenciaFechada(hojeBR(), 20));
  const [aba, setAba] = useState('demonstrativo');

  const [dadosEmpresa, setDadosEmpresa] = useState(null);   // { termo, contas, emitidos }
  const [notas, setNotas] = useState(null);                 // null = carregando
  const [titulos, setTitulos] = useState([]);               // títulos sem nota lançados pela CCI (Webposto)
  const [lendoTitulos, setLendoTitulos] = useState(false);
  const [marcandoTitulo, setMarcandoTitulo] = useState(null);
  const [filtroLancadoPor, setFiltroLancadoPor] = useState('');   // '' = todos (só filtra a lista, não o cálculo)
  const [emitido, setEmitido] = useState(null);             // demonstrativo emitido da competência
  const [ocupado, setOcupado] = useState(false);
  const [excluindo, setExcluindo] = useState(null);         // { id, motivo } da nota sendo tirada da cobrança
  const [identificando, setIdentificando] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [lista, chs, ras] = await Promise.all([
          clientesService.listarClientes(), mapService.listarChavesApi(), autosystemService.listarRedes().catch(() => []),
        ]);
        const validos = (lista || []).filter(c => c.chave_api_id || c.as_rede_id);
        setClientes(validos);
        const idsWp = new Set(validos.filter(c => c.chave_api_id).map(c => c.chave_api_id));
        setChaves((chs || []).filter(ch => ch.ativo !== false && idsWp.has(ch.id)));
        const idsAs = new Set(validos.filter(c => c.as_rede_id).map(c => c.as_rede_id));
        setRedesAS((ras || []).filter(r => idsAs.has(r.id)));
      } catch (e) { setToast({ tipo: 'error', mensagem: e.message }); }
      finally { setCarregando(false); }
    })();
  }, []);

  const contagensPorRede = useMemo(() => {
    const m = new Map();
    clientes.forEach(c => { const k = c.chave_api_id || c.as_rede_id; if (k) m.set(k, (m.get(k) || 0) + 1); });
    return m;
  }, [clientes]);
  const empresas = useMemo(() => (!redeSel ? [] : clientes
    .filter(c => (redeSel.tipo === 'webposto' ? c.chave_api_id === redeSel.id : c.as_rede_id === redeSel.id && !c.chave_api_id))
    .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''))), [clientes, redeSel]);
  const cliente = empresas.find(c => c.id === clienteId) || null;
  const cab = useMemo(() => (cliente ? { empresa: cliente.razao_social || cliente.nome, cnpj: cliente.cnpj ? formatCNPJ(cliente.cnpj) : '' } : null), [cliente]);

  // Empresa: termos, contas e emitidos
  const carregarEmpresa = useCallback(async () => {
    if (!clienteId) { setDadosEmpresa(null); return; }
    try {
      const [termo, contas, emitidos] = await Promise.all([
        cobrancaService.obterTermo(clienteId), cobrancaService.listarContas(clienteId), cobrancaService.listarDemonstrativos(clienteId),
      ]);
      setDadosEmpresa({ clienteId, termo, contas, emitidos });
    } catch (e) { setToast({ tipo: 'error', mensagem: e.message }); setDadosEmpresa({ clienteId, termo: null, contas: [], emitidos: [] }); }
  }, [clienteId]);
  useEffect(() => { setDadosEmpresa(null); carregarEmpresa(); }, [carregarEmpresa]);

  const termo = dadosEmpresa?.clienteId === clienteId ? dadosEmpresa.termo : null;
  const ehWebposto = !!cliente?.chave_api_id;
  const diaFim = termo?.dia_fim_periodo || 20;

  // Competência: notas do período e demonstrativo já emitido
  const carregarCompetencia = useCallback(async () => {
    if (!clienteId || !termo || !/^\d{4}-\d{2}$/.test(competencia)) { setNotas([]); setTitulos([]); setEmitido(null); return; }
    setNotas(null);
    try {
      const p = periodoDaCompetencia(competencia, diaFim);
      const [ns, ts, em] = await Promise.all([
        cobrancaService.listarNotasPeriodo(clienteId, p.de, p.ate),
        ehWebposto ? cobrancaService.listarTitulosPeriodo(clienteId, p.de, p.ate) : Promise.resolve([]),
        cobrancaService.obterDemonstrativo(clienteId, competencia),
      ]);
      setNotas(ns); setTitulos(ts); setEmitido(em);
    } catch (e) { setToast({ tipo: 'error', mensagem: e.message }); setNotas([]); setTitulos([]); setEmitido(null); }
  }, [clienteId, termo, competencia, diaFim, ehWebposto]);
  useEffect(() => { carregarCompetencia(); }, [carregarCompetencia]);

  const calculo = useMemo(() => {
    if (!termo || !notas || !/^\d{4}-\d{2}$/.test(competencia)) return null;
    try { return calcularDemonstrativo({ termo, contas: dadosEmpresa?.contas || [], notas, titulos, competencia }); }
    catch { return null; }
  }, [termo, notas, titulos, competencia, dadosEmpresa]);

  // O que a tela mostra: o emitido (fotografia) ou a prévia calculada agora
  const d = emitido?.dados || calculo;
  const ehEmitido = !!emitido;

  const emitir = async () => {
    if (!calculo || !cab) return;
    if (!confirm(`Emitir o demonstrativo de ${rotuloCompetencia(competencia)} de ${cab.empresa}, no valor de ${formatCurrency(calculo.total)}? Depois de emitido ele não muda mais (para corrigir, exclua e emita de novo).`)) return;
    setOcupado(true);
    try {
      setEmitido(await cobrancaService.emitirDemonstrativo(clienteId, calculo, cab));
      await carregarEmpresa();
      setToast({ tipo: 'success', mensagem: 'Demonstrativo emitido. Exporte o PDF para enviar ao cliente.' });
    } catch (e) { setToast({ tipo: 'error', mensagem: e.message }); }
    finally { setOcupado(false); }
  };

  const excluirEmitido = async (dem) => {
    if (!confirm(`Excluir o demonstrativo emitido de ${rotuloCompetencia(String(dem.competencia).slice(0, 7))}? Se ele já foi enviado ao cliente, avise que será substituído.`)) return;
    setOcupado(true);
    try {
      await cobrancaService.excluirDemonstrativo(dem.id);
      await Promise.all([carregarEmpresa(), carregarCompetencia()]);
    } catch (e) { setToast({ tipo: 'error', mensagem: e.message }); }
    finally { setOcupado(false); }
  };

  const confirmarExclusaoNota = async (id, motivo) => {
    try {
      await cobrancaService.definirExclusaoNota(id, motivo);
      setExcluindo(null);
      await carregarCompetencia();
    } catch (e) { setToast({ tipo: 'error', mensagem: e.message }); }
  };

  // Consulta o sistema de gestão: quem lançou as notas do período que ainda não têm usuário
  const identificar = async () => {
    if (!calculo) return;
    setIdentificando(true);
    try {
      const r = await cobrancaService.identificarQuemLancou(clienteId, calculo.periodo.de, calculo.periodo.ate);
      await carregarCompetencia();
      const mensagem = !r.pendentes ? 'Todas as notas do período já tinham quem lançou.'
        : `${r.identificadas} de ${r.pendentes} nota(s) com quem lançou identificado.` +
          (r.incompleta ? ' A busca não terminou: clique de novo para continuar.' : r.sem_identificacao ? ` ${r.sem_identificacao} não foram encontradas no sistema de gestão.` : '');
      setToast({ tipo: r.incompleta || (r.pendentes && !r.identificadas) ? 'warning' : 'success', mensagem });
    } catch (e) { setToast({ tipo: 'error', mensagem: e.message }); }
    finally { setIdentificando(false); }
  };

  // Títulos sem nota: lê na auditoria do Webposto os do período (o servidor grava; a escolha fica)
  const lerTitulos = async () => {
    if (!calculo) return;
    setLendoTitulos(true);
    try {
      const r = await cobrancaService.lerTitulosErp(clienteId, calculo.periodo.de, calculo.periodo.ate);
      await carregarCompetencia();
      setToast({
        tipo: r.incompleta ? 'warning' : 'success',
        mensagem: `${r.titulos} título(s) sem nota lidos do Webposto${r.excluidos ? `, ${r.excluidos} excluído(s) no ERP` : ''}.` + (r.incompleta ? ' A leitura não terminou: clique de novo para continuar.' : ''),
      });
    } catch (e) { setToast({ tipo: 'error', mensagem: e.message }); }
    finally { setLendoTitulos(false); }
  };

  const marcarTitulo = async (t, cobrar) => {
    setMarcandoTitulo(`${t.id}:cobrar`);
    try {
      await cobrancaService.definirCobrancaTitulo(t.id, cobrar);
      setTitulos(lista => lista.map(x => (x.id === t.id ? { ...x, cobrar } : x)));
    } catch (e) { setToast({ tipo: 'error', mensagem: e.message }); }
    finally { setMarcandoTitulo(null); }
  };
  // Serviço (marcado) → "Notas de serviços lançados"; sem marca → "Outras contas"
  const marcarServico = async (t, servico) => {
    setMarcandoTitulo(`${t.id}:servico`);
    try {
      await cobrancaService.definirServicoTitulo(t.id, servico);
      setTitulos(lista => lista.map(x => (x.id === t.id ? { ...x, servico } : x)));
    } catch (e) { setToast({ tipo: 'error', mensagem: e.message }); }
    finally { setMarcandoTitulo(null); }
  };

  const pdf = async (dados, em) => {
    try { await baixarPdfDemonstrativo(dados, dados.cabecalho || cab, em ? { em: em.emitido_em, por: em.emitido_por_nome } : null); }
    catch (e) { setToast({ tipo: 'error', mensagem: e.message }); }
  };
  const pdfTitulos = async (dados) => {
    try { await baixarPdfRelacaoTitulos(dados, dados.cabecalho || cab); }
    catch (e) { setToast({ tipo: 'error', mensagem: e.message }); }
  };
  const pdfDoHistorico = async (dem) => {
    try {
      const completo = await cobrancaService.obterDemonstrativo(clienteId, String(dem.competencia).slice(0, 7));
      if (completo) await pdf(completo.dados, completo);
    } catch (e) { setToast({ tipo: 'error', mensagem: e.message }); }
  };
  // Títulos da tela (cobrados + não cobrados) e o filtro por quem lançou
  const titulosTela = useMemo(() => (!d?.titulos ? [] : [
    ...d.titulos.lista.map(t => ({ ...t, cobrar: true })), ...d.titulos.nao_cobrados.map(t => ({ ...t, cobrar: false })),
  ].sort((a, b) => String(a.data_lancamento).localeCompare(String(b.data_lancamento)) || String(a.referencia).localeCompare(String(b.referencia)))), [d]);
  const lancadoresTitulos = useMemo(() => {
    const m = new Map();
    titulosTela.forEach(t => { const u = t.lancado_por || ''; m.set(u, (m.get(u) || 0) + 1); });
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [titulosTela]);
  const filtroValido = lancadoresTitulos.some(([u]) => u === filtroLancadoPor) ? filtroLancadoPor : '';
  const titulosVisiveis = filtroValido ? titulosTela.filter(t => (t.lancado_por || '') === filtroValido) : titulosTela;

  const csv = () => baixarArquivo('\uFEFF' + paraCsv(linhasNotas(d.notas.lista), COLUNAS_NOTAS),
    `notas-lancadas-${competencia}.csv`, 'text/csv;charset=utf-8');

  return (
    <div>
      <PageHeader title="Cobrança do BPO" description="Demonstrativo mensal por empresa: parcela fixa, contas bancárias conciliadas e notas lançadas no período" />

      <div className={`${cartao} mb-4`}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="min-w-0 flex-1">
            <span className={rot}>Rede</span>
            <SeletorRedeBPO chavesApi={chaves} redesAutosystem={redesAS} contagensPorRede={contagensPorRede}
              value={redeSel} onChange={(v) => { setRedeSel(v); setClienteId(''); }} disabled={carregando} />
          </div>
          <div className="min-w-0 lg:w-80">
            <span className={rot}>Empresa</span>
            <SeletorEmpresaBPO empresas={empresas} value={clienteId} onChange={(v) => setClienteId(v === 'todas' ? '' : v)} permitirTodas={false}
              disabled={!redeSel} destaque={!!redeSel && !clienteId} placeholder={redeSel ? 'Escolha a empresa' : 'Escolha a rede primeiro'} />
          </div>
          <div className="lg:w-44">
            <label className={rot} htmlFor="cob-comp">Competência</label>
            <input id="cob-comp" type="month" value={competencia} onChange={e => setCompetencia(e.target.value)}
              className="h-10 w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 text-sm text-gray-900 dark:text-gray-100" />
          </div>
        </div>
      </div>

      {!cliente ? (
        <div className={`${cartao} py-14 text-center`}>
          <span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-700 text-white"><Receipt className="h-7 w-7" aria-hidden="true" /></span>
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Escolha a rede e a empresa</p>
          <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">A cobrança é por empresa (CNPJ), como no contrato.</p>
        </div>
      ) : !dadosEmpresa || dadosEmpresa.clienteId !== clienteId ? (
        <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-blue-600" /></div>
      ) : (
        <>
          <div className="mb-4 flex gap-1 border-b border-gray-200 dark:border-white/10" role="tablist">
            {ABAS.map(([k, nome]) => (
              <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => setAba(k)}
                className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${aba === k ? 'border-blue-600 text-blue-700 dark:text-blue-300' : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400'}`}>
                {nome}{k === 'emitidos' && dadosEmpresa.emitidos.length ? ` (${dadosEmpresa.emitidos.length})` : ''}
              </button>
            ))}
          </div>

          {aba === 'termos' && (
            <div className="space-y-4">
              <TermosCobranca clienteId={clienteId} termo={termo} contas={dadosEmpresa.contas} onMudou={carregarEmpresa} onToast={setToast} />
              <UsuariosCciRede rede={redeSel} onMudou={carregarCompetencia} onToast={setToast} />
            </div>
          )}

          {aba === 'emitidos' && (
            <div className={cartao}>
              {dadosEmpresa.emitidos.length === 0 ? (
                <p className="text-sm italic text-gray-500 dark:text-gray-400">Nenhum demonstrativo emitido para esta empresa.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    <tr><th className="py-1.5">Competência</th><th>Período</th><th className="text-right">Total</th><th className="pl-4">Emitido</th><th /></tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-white/10 text-gray-800 dark:text-gray-200">
                    {dadosEmpresa.emitidos.map(dem => (
                      <tr key={dem.id}>
                        <td className="py-2 font-medium">{rotuloCompetencia(String(dem.competencia).slice(0, 7))}</td>
                        <td>{dataBR(dem.periodo_de)} a {dataBR(dem.periodo_ate)}</td>
                        <td className="text-right font-mono tabular-nums">{formatCurrency(dem.total)}</td>
                        <td className="pl-4 text-[12px] text-gray-600 dark:text-gray-300">{new Date(dem.emitido_em).toLocaleString('pt-BR')}{dem.emitido_por_nome ? ` · ${dem.emitido_por_nome}` : ''}</td>
                        <td className="whitespace-nowrap text-right">
                          <button type="button" onClick={() => pdfDoHistorico(dem)} className="p-2 rounded-lg text-gray-600 hover:bg-gray-100 dark:hover:bg-white/[0.06]" aria-label="Baixar PDF" title="Baixar PDF"><FileDown className="h-4 w-4" /></button>
                          <button type="button" onClick={() => excluirEmitido(dem)} disabled={ocupado} className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10" aria-label="Excluir demonstrativo" title="Excluir para emitir de novo"><Trash2 className="h-4 w-4" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {aba === 'demonstrativo' && (!termo ? (
            <div className={`${cartao} py-10 text-center`}>
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Esta empresa ainda não tem termos de cobrança</p>
              <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">Cadastre o início dos serviços, a parcela fixa, os preços e as contas bancárias.</p>
              <button type="button" onClick={() => setAba('termos')} className="mt-3 inline-flex h-9 items-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700">Cadastrar termos</button>
            </div>
          ) : !d ? (
            <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-blue-600" /></div>
          ) : (
            <div className="space-y-4">
              <div className={`${cartao} flex flex-wrap items-center gap-3`}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-gray-600 dark:text-gray-300">
                    {cab.empresa} · competência <strong>{rotuloCompetencia(d.competencia)}</strong> · período {dataBR(d.periodo.de)} a {dataBR(d.periodo.ate)}
                  </p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-gray-100 font-mono tabular-nums">{formatCurrency(d.total)}</p>
                  {ehEmitido ? (
                    <p className="mt-0.5 inline-flex items-center gap-1.5 text-[12.5px] text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" /> Emitido em {new Date(emitido.emitido_em).toLocaleString('pt-BR')}{emitido.emitido_por_nome ? ` por ${emitido.emitido_por_nome}` : ''}. Os valores abaixo são os da emissão.
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[12.5px] text-amber-700 dark:text-amber-300">Prévia: calculada agora, ainda não emitida.</p>
                  )}
                </div>
                <button type="button" onClick={() => pdf(d, emitido)} className={btn}><FileDown className="h-4 w-4" /> PDF</button>
                <button type="button" onClick={csv} disabled={!d.notas.lista.length} className={btn}><FileDown className="h-4 w-4" /> Notas (CSV)</button>
                <button type="button" onClick={() => pdfTitulos(d)} disabled={!d.titulos?.lista?.length} className={btn}
                  title="Relação dos títulos cobrados, à parte do demonstrativo, para quando o cliente pedir"><FileDown className="h-4 w-4" /> Títulos (PDF)</button>
                {ehEmitido
                  ? <button type="button" onClick={() => excluirEmitido(emitido)} disabled={ocupado} className={`${btn} text-rose-700`}><Trash2 className="h-4 w-4" /> Excluir para refazer</button>
                  : <button type="button" onClick={emitir} disabled={ocupado || !termo.ativo} title={termo.ativo ? '' : 'A cobrança desta empresa está inativa'}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                      {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Emitir
                    </button>}
              </div>

              {!ehEmitido && d.avisos?.length > 0 && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-500/20 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-800 dark:text-amber-300">
                  {d.avisos.map(a => <p key={a} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" /> {a}</p>)}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className={cartao}>
                  <p className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">Parcela fixa{d.fixa.proporcional ? ` · proporcional (${d.fixa.dias_servico} de ${d.fixa.dias_mes} dias)` : ''}</p>
                  <table className="w-full text-sm"><tbody className="divide-y divide-gray-100 dark:divide-white/10 text-gray-800 dark:text-gray-200">
                    {d.fixa.itens.map(i => <tr key={i.descricao}><td className="py-1.5">{i.descricao}</td><td className="text-right font-mono tabular-nums">{formatCurrency(i.valor)}</td></tr>)}
                    <tr className="font-semibold"><td className="py-1.5">Parcela fixa</td><td className="text-right font-mono tabular-nums">{formatCurrency(d.fixa.total)}</td></tr>
                  </tbody></table>
                </div>
                <div className={cartao}>
                  <p className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">Contas bancárias conciliadas · mês {dataBR(d.mes.de)} a {dataBR(d.mes.ate)}</p>
                  {d.contas.length === 0 ? <p className="text-sm italic text-gray-500 dark:text-gray-400">Nenhuma conta no mês.</p> : (
                    <table className="w-full text-sm"><tbody className="divide-y divide-gray-100 dark:divide-white/10 text-gray-800 dark:text-gray-200">
                      {d.contas.map(c => (
                        <tr key={c.id}>
                          <td className="py-1.5">{c.banco} {c.conta}<span className="block text-[11px] text-gray-500 dark:text-gray-400">{rotuloTipoConta(c.tipo)}{c.proporcional ? ` · ${c.dias} de ${c.dias_mes ?? c.dias_periodo} dias` : ''}</span></td>
                          <td className="text-right font-mono tabular-nums">{formatCurrency(c.valor)}</td>
                        </tr>
                      ))}
                      <tr className="font-semibold"><td className="py-1.5">Contas bancárias</td><td className="text-right font-mono tabular-nums">{formatCurrency(d.total_contas)}</td></tr>
                    </tbody></table>
                  )}
                </div>
              </div>

              <div className={cartao}>
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Notas lançadas pela CCI · {d.notas.quantidade} × {formatCurrency(d.notas.preco)}</p>
                  <div className="flex items-center gap-3">
                    {!ehEmitido && (
                      <button type="button" onClick={identificar} disabled={identificando} className={btn}
                        title="Consulta o sistema de gestão para saber quem lançou as notas do período que ainda não têm usuário">
                        {identificando ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserSearch className="h-4 w-4" />}
                        {identificando ? 'Consultando o sistema de gestão…' : 'Identificar quem lançou'}
                      </button>
                    )}
                    <p className="font-mono tabular-nums text-sm font-semibold text-gray-900 dark:text-gray-100">{formatCurrency(d.notas.total)}</p>
                  </div>
                </div>
                {d.notas.lista.length + d.notas.excluidas.length === 0 ? (
                  <p className="text-sm italic text-gray-500 dark:text-gray-400">Nenhuma nota lançada no período.</p>
                ) : (
                  <div className="max-h-[420px] overflow-auto">
                    <table className="w-full min-w-[760px] text-[12.5px]">
                      <thead className="sticky top-0 bg-white dark:bg-slate-900 text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        <tr><th className="py-1.5">Nº NF</th><th>Fornecedor</th><th>Emissão</th><th>Lançamento</th><th>Lançada por</th><th className="text-right">Valor</th><th /></tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-white/10 text-gray-800 dark:text-gray-200">
                        {/* `fora`: por que a nota não é cobrada ('excluida' à mão, 'nao_cci' ou 'sem_usuario'); emitidos antigos não têm o campo */}
                        {[...d.notas.lista.map(n => ({ ...n, fora: null })), ...d.notas.excluidas.map(n => ({ ...n, fora: n.fora || 'excluida' }))].map(n => {
                          const l = linhasNotas([n])[0];
                          return (
                            <tr key={n.id} className={n.fora ? 'text-gray-400 dark:text-gray-500' : ''}>
                              <td className="py-1.5 font-mono">{l.numero || '—'}</td>
                              <td className={n.fora ? 'line-through' : ''}>{n.fornecedor || '—'}{n.fora && <span className="ml-2 no-underline inline-block text-[11px] text-rose-600 dark:text-rose-400">fora da cobrança: {n.motivo_exclusao}</span>}</td>
                              <td>{l.emissao}</td><td>{l.lancamento}</td>
                              <td>{n.lancado_por || '—'}</td>
                              <td className="text-right font-mono tabular-nums">{formatCurrency(n.valor)}</td>
                              <td className="whitespace-nowrap text-right">
                                {!ehEmitido && n.fora === 'excluida' && (
                                  <button type="button" onClick={() => confirmarExclusaoNota(n.id, '')} className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-white/[0.06]" aria-label="Voltar a cobrar a nota" title="Voltar a cobrar"><Undo2 className="h-4 w-4" /></button>
                                )}
                                {!ehEmitido && !n.fora && (
                                  <button type="button" onClick={() => setExcluindo({ id: n.id, motivo: '' })} className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-white/[0.06]" aria-label="Tirar a nota da cobrança" title="Tirar da cobrança"><Ban className="h-4 w-4" /></button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {excluindo && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/50 dark:bg-rose-500/[0.06] p-3">
                    <input autoFocus value={excluindo.motivo} onChange={e => setExcluindo({ ...excluindo, motivo: e.target.value })}
                      onKeyDown={e => { if (e.key === 'Enter') confirmarExclusaoNota(excluindo.id, excluindo.motivo); if (e.key === 'Escape') setExcluindo(null); }}
                      placeholder="Motivo (ex.: relançamento por erro da CCI, nota em duplicidade)" aria-label="Motivo para tirar a nota da cobrança"
                      className="h-9 min-w-[240px] flex-1 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-2 text-sm text-gray-900 dark:text-gray-100" />
                    <button type="button" onClick={() => setExcluindo(null)} className={btn}>Cancelar</button>
                    <button type="button" onClick={() => confirmarExclusaoNota(excluindo.id, excluindo.motivo)} className="inline-flex h-9 items-center rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700">Tirar da cobrança</button>
                  </div>
                )}
                <p className="mt-2 text-[11.5px] text-gray-500 dark:text-gray-400">
                  Só entram as notas lançadas no sistema de gestão por usuário da CCI (marcados em &quot;Termos e contas&quot;), no período: pela data de entrada no ERP ou, sem ela, o dia em que o portal viu o lançamento. Notas em duplicidade ou relançadas por erro da CCI devem ser tiradas da cobrança.
                </p>
              </div>

              <div className={cartao}>
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                    Títulos lançados sem nota de entrada · {d.titulos?.quantidade || 0} cobrado(s) × {formatCurrency(d.titulos?.preco || 0)}
                    {d.titulos && (() => { const dv = divisaoTitulos(d.titulos); return (
                      <span className="mt-0.5 block text-[12px] font-normal text-gray-500 dark:text-gray-400">
                        Notas de serviços lançados: {dv.servicos.quantidade} · Outras contas: {dv.outras.quantidade}
                      </span>
                    ); })()}
                  </p>
                  <div className="flex items-center gap-3">
                    {!ehEmitido && ehWebposto && (
                      <button type="button" onClick={lerTitulos} disabled={lendoTitulos} className={btn}
                        title="Lê na auditoria do Webposto os títulos a pagar incluídos no período sem nota de entrada vinculada">
                        {lendoTitulos ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                        {lendoTitulos ? 'Lendo o Webposto…' : 'Buscar títulos no Webposto'}
                      </button>
                    )}
                    <p className="font-mono tabular-nums text-sm font-semibold text-gray-900 dark:text-gray-100">{formatCurrency(d.titulos?.total || 0)}</p>
                  </div>
                </div>
                {!d.titulos ? (
                  <p className="text-sm italic text-gray-500 dark:text-gray-400">Este demonstrativo foi emitido antes da cobrança de títulos.</p>
                ) : !ehWebposto && !ehEmitido ? (
                  <p className="text-sm italic text-gray-500 dark:text-gray-400">Por enquanto a leitura dos títulos está disponível só para redes Webposto.</p>
                ) : d.titulos.lista.length + d.titulos.nao_cobrados.length === 0 ? (
                  <p className="text-sm italic text-gray-500 dark:text-gray-400">
                    {ehEmitido ? 'Nenhum título cobrado.' : 'Nenhum título sem nota lançado no período. Clique em "Buscar títulos no Webposto" para ler o período.'}
                  </p>
                ) : (
                  <>
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <label htmlFor="cob-filtro-lancado" className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Lançado por</label>
                    <select id="cob-filtro-lancado" value={filtroValido} onChange={e => setFiltroLancadoPor(e.target.value)}
                      className="h-8 min-w-[220px] rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-2 text-[12.5px] text-gray-900 dark:text-gray-100">
                      <option value="">Todos ({titulosTela.length})</option>
                      {lancadoresTitulos.map(([u, n]) => <option key={u} value={u}>{u || '(sem usuário)'} ({n})</option>)}
                    </select>
                    {filtroValido && (
                      <span className="text-[12px] text-gray-500 dark:text-gray-400">
                        {titulosVisiveis.length} de {titulosTela.length} título(s) · {titulosVisiveis.filter(t => t.cobrar).length} marcado(s) para cobrar
                      </span>
                    )}
                  </div>
                  <div className="max-h-[480px] overflow-auto rounded-lg border border-gray-200 dark:border-white/10">
                    <table className="w-full min-w-[1080px] border-separate border-spacing-0 text-[12.5px]">
                      <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-slate-800 text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        <tr className="[&>th]:border-b [&>th]:border-gray-200 dark:[&>th]:border-white/10 [&>th]:px-3 [&>th]:py-2 [&>th]:whitespace-nowrap">
                          <th className="w-16 text-center">Cobrar</th><th className="w-16 text-center" title="Marque se o título era lançamento de serviço (vai para Notas de serviços lançados); sem marca vai para Outras contas">Serviço</th><th>Título</th><th>Fornecedor</th><th>Plano de contas</th>
                          <th>Lançamento</th><th>Vencimento</th><th>Lançado por</th><th className="text-right">Valor</th>
                        </tr>
                      </thead>
                      <tbody className="text-gray-800 dark:text-gray-200">
                        {titulosVisiveis.map(t => (
                            <tr key={t.id}
                              className={`[&>td]:border-b [&>td]:border-gray-100 dark:[&>td]:border-white/10 [&>td]:px-3 [&>td]:py-2 [&>td]:align-top transition-colors ${t.cobrar ? 'bg-blue-50/70 dark:bg-blue-500/10' : 'hover:bg-gray-50 dark:hover:bg-white/[0.03]'}`}>
                              <td className="text-center">
                                {marcandoTitulo === `${t.id}:cobrar` ? <Loader2 className="mx-auto h-4 w-4 animate-spin text-blue-600" /> : (
                                  <input type="checkbox" checked={t.cobrar} disabled={ehEmitido} onChange={e => marcarTitulo(t, e.target.checked)}
                                    className="h-4 w-4 cursor-pointer rounded border-gray-300 text-blue-600 disabled:cursor-default" aria-label={`Cobrar o título ${t.numero || t.referencia}`} />
                                )}
                              </td>
                              <td className="text-center">
                                {marcandoTitulo === `${t.id}:servico` ? <Loader2 className="mx-auto h-4 w-4 animate-spin text-teal-600" /> : (
                                  <input type="checkbox" checked={!!t.servico} disabled={ehEmitido} onChange={e => marcarServico(t, e.target.checked)}
                                    className="h-4 w-4 cursor-pointer rounded border-gray-300 text-teal-600 disabled:cursor-default" aria-label={`O título ${t.numero || t.referencia} era lançamento de serviço`} />
                                )}
                              </td>
                              <td className="min-w-[190px] max-w-[280px]">
                                <span className="font-medium text-gray-900 dark:text-gray-100">{t.numero || t.referencia}</span>
                                {t.parcelas && t.parcelas !== '1' && <span className="ml-1.5 rounded bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 text-[10.5px] text-gray-600 dark:text-gray-300">{t.parcela}/{t.parcelas}</span>}
                                {t.descricao && <span className="mt-0.5 block text-[11.5px] leading-snug text-gray-500 dark:text-gray-400">{t.descricao}</span>}
                              </td>
                              <td className="min-w-[200px]">{t.fornecedor || '—'}</td>
                              <td className="min-w-[170px] text-[11.5px] text-gray-600 dark:text-gray-300">{t.plano_conta || '—'}</td>
                              <td className="whitespace-nowrap tabular-nums">{dataBR(t.data_lancamento)}</td>
                              <td className="whitespace-nowrap tabular-nums">{dataBR(t.vencimento) || '—'}</td>
                              <td className="whitespace-nowrap">{t.lancado_por || '—'}</td>
                              <td className="whitespace-nowrap text-right font-mono tabular-nums font-medium text-gray-900 dark:text-gray-100">{formatCurrency(t.valor)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                  </>
                )}
                <p className="mt-2 text-[11.5px] text-gray-500 dark:text-gray-400">
                  Todos os títulos a pagar incluídos no Webposto no período sem nota de entrada vinculada, de qualquer usuário (os que nascem da nota já são cobrados pela nota). Marque em &quot;Cobrar&quot; os que entram na fatura e em &quot;Serviço&quot; os que eram lançamento de serviço: no demonstrativo eles vão para &quot;Notas de serviços lançados&quot; e os demais para &quot;Outras contas&quot;. Títulos excluídos depois no Webposto saem da lista.
                </p>
              </div>
            </div>
          ))}
        </>
      )}

      {toast && <Toast tipo={toast.tipo} mensagem={toast.mensagem} onClose={() => setToast(null)} />}
    </div>
  );
}
