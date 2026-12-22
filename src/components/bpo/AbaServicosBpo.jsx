// Contas a pagar › aba "Serviços" (migration 266): NFS-e em que as empresas da
// rede são TOMADORAS, trazidas da Distribuição Nacional da Receita (ADN) pela
// Edge nfse-sync com o certificado A1 da raiz do CNPJ. Mês de emissão, busca,
// prestador e situação; XML (do banco) e PDF (DANFSe, pela Receita).
// Etiquetas por nota (migration 270): "Lançado no sistema", "Sem boleto"…;
// CCI e cliente marcam, só a CCI mexe no catálogo.
// Fica dentro do painel da aba (AbasPagina): busca e empresa vêm do painel.

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Copy, FileCode2, FileText, Loader2, RefreshCw, Settings2,
} from 'lucide-react';
import * as nfseService from '../../services/nfseService';
import { formatCurrency } from '../../utils/format';
import { alternarNoMapa, filtrarPorEtiqueta } from '../../utils/etiquetasNfse';
import { ChipEtiqueta, ModalGerenciarEtiquetas, SeletorEtiquetas } from './EtiquetasNfse';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const soDigitos = (v) => String(v ?? '').replace(/\D/g, '');
const fmtCnpj = (v) => {
  const d = soDigitos(v);
  return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
    : d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : (v || '');
};
const dataBR = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—');
const dataHoraBR = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const ultimoDia = (mes) => { const [a, m] = mes.split('-').map(Number); return `${mes}-${String(new Date(a, m, 0).getDate()).padStart(2, '0')}`; };
const somaMes = (mes, n) => { const [a, m] = mes.split('-').map(Number); const d = new Date(a, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const valorNota = (n) => Number(n.valor_servico ?? n.valor_liquido) || 0;
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const SITUACOES = [['todas', 'Todas'], ['normal', 'Normais'], ['cancelada', 'Canceladas']];

function ChipSituacaoNfse({ s }) {
  if (s === 'normal') return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200"><CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Normal</span>;
  return <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 ring-1 ring-red-200">{s === 'substituida' ? 'Substituída' : 'Cancelada'}</span>;
}

const VAZIO = new Set();
const COLUNAS = 'md:grid-cols-[minmax(0,1fr)_7rem_6rem_7rem_6rem_10.5rem]';

export default function AbaServicosBpo({ empresas = [], empresaFiltro = '', busca = '', multiEmpresa = false, chaveApiId = null, asRedeId = null, ehAdmin = false, usuarioNome = '', onContagem }) {
  const hoje = new Date();
  const [mes, setMes] = useState(`${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`);
  const [notas, setNotas] = useState([]);
  const [sync, setSync] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(null);
  const [situacao, setSituacao] = useState('todas');
  const [prestador, setPrestador] = useState('');
  const [sincronizando, setSincronizando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [aberta, setAberta] = useState(null);
  const [baixando, setBaixando] = useState(null); // `${id}:xml|pdf`
  const [erroBaixar, setErroBaixar] = useState(null);
  const [copiada, setCopiada] = useState(null);
  const [etiquetas, setEtiquetas] = useState([]);
  const [mapaEtq, setMapaEtq] = useState(new Map()); // documento_id → Set(etiqueta_id)
  const [filtroEtq, setFiltroEtq] = useState(''); // '' | 'sem' | 'com:<id>' | 'nao:<id>'
  const [gravandoEtq, setGravandoEtq] = useState(new Set()); // notas com gravação em curso
  const [erroEtq, setErroEtq] = useState(null);
  const [gerenciarEtq, setGerenciarEtq] = useState(false);

  const ids = useMemo(() => (empresaFiltro ? [empresaFiltro] : empresas.map(e => e.id)), [empresaFiltro, empresas]);
  const chaveIds = ids.join(',');
  const nomeEmpresa = useMemo(() => new Map(empresas.map(e => [e.id, e.nome])), [empresas]);

  const carregar = useCallback(async () => {
    setCarregando(true); setErro(null);
    try {
      const [ns, st] = await Promise.all([
        nfseService.listarNotas({ clienteIds: ids, de: `${mes}-01`, ate: ultimoDia(mes) }),
        nfseService.situacaoSync(ids),
      ]);
      const mapa = await nfseService.listarEtiquetasDasNotas(ns.map(n => n.id));
      setNotas(ns); setSync(st); setMapaEtq(mapa);
    } catch (e) { setErro(e.message); }
    finally { setCarregando(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveIds, mes]);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => { setPrestador(''); }, [mes, chaveIds]);

  const carregarEtiquetas = useCallback(async () => {
    try { setEtiquetas(await nfseService.listarEtiquetas()); }
    catch (e) { setErroEtq(e.message); }
  }, []);
  useEffect(() => { carregarEtiquetas(); }, [carregarEtiquetas]);
  const etiquetaPorId = useMemo(() => new Map(etiquetas.map(e => [e.id, e])), [etiquetas]);
  // filtro de uma etiqueta que foi excluída volta para "todas"
  useEffect(() => {
    const id = filtroEtq.split(':')[1];
    if (id && etiquetas.length && !etiquetaPorId.has(id)) setFiltroEtq('');
  }, [filtroEtq, etiquetas.length, etiquetaPorId]);

  // Marca/desmarca já na tela; desfaz se o banco recusar
  const alternarEtiqueta = async (n, etiquetaId, ligar) => {
    setErroEtq(null);
    setMapaEtq(m => alternarNoMapa(m, n.id, etiquetaId, ligar));
    setGravandoEtq(s => new Set(s).add(n.id));
    try {
      await (ligar ? nfseService.aplicarEtiqueta(n, etiquetaId, usuarioNome) : nfseService.retirarEtiqueta(n, etiquetaId));
    } catch (e) {
      setMapaEtq(m => alternarNoMapa(m, n.id, etiquetaId, !ligar));
      setErroEtq(`Não foi possível ${ligar ? 'marcar' : 'retirar'} a etiqueta: ${e.message}`);
    } finally {
      setGravandoEtq(s => { const x = new Set(s); x.delete(n.id); return x; });
    }
  };
  // Catálogo mudou (CCI): recarrega e tira das notas as etiquetas excluídas
  const aposMudarCatalogo = async () => {
    const lista = await nfseService.listarEtiquetas();
    setEtiquetas(lista);
    const vivas = new Set(lista.map(e => e.id));
    setMapaEtq(m => {
      const novo = new Map();
      m.forEach((set, doc) => { const f = new Set([...set].filter(id => vivas.has(id))); if (f.size) novo.set(doc, f); });
      return novo;
    });
  };

  // Filtros: busca (prestador, CNPJ, número, chave, serviço) → prestador → situação
  const filtradas = useMemo(() => {
    const b = semAcento(busca.trim());
    const bDig = soDigitos(busca);
    return filtrarPorEtiqueta(notas, mapaEtq, filtroEtq).filter(n => {
      if (prestador && n.prestador_cnpj !== prestador) return false;
      if (!b) return true;
      return semAcento(n.prestador_nome).includes(b) || semAcento(n.descricao_servico).includes(b) || semAcento(n.municipio).includes(b)
        || (bDig && (soDigitos(n.prestador_cnpj).includes(bDig) || String(n.numero || '').includes(bDig) || n.chave.includes(bDig)));
    });
  }, [notas, busca, prestador, mapaEtq, filtroEtq]);
  const contagem = {
    todas: filtradas.length,
    normal: filtradas.filter(n => n.situacao === 'normal').length,
    cancelada: filtradas.filter(n => n.situacao !== 'normal').length,
  };
  const visiveis = situacao === 'todas' ? filtradas : filtradas.filter(n => (situacao === 'normal' ? n.situacao === 'normal' : n.situacao !== 'normal'));
  const total = visiveis.filter(n => n.situacao === 'normal').reduce((s, n) => s + valorNota(n), 0);
  useEffect(() => { onContagem?.(notas.length); }, [notas.length, onContagem]);

  const prestadores = useMemo(() => {
    const m = new Map();
    notas.forEach(n => { if (n.prestador_cnpj && !m.has(n.prestador_cnpj)) m.set(n.prestador_cnpj, n.prestador_nome || fmtCnpj(n.prestador_cnpj)); });
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [notas]);

  // Situação da busca na Receita
  // "Sincronizado em" só conta as empresas que a Receita respondeu de fato
  const ultimoSync = sync.reduce((m, s) => (s.ultimo_ok && s.ultimo_sync_em && (!m || s.ultimo_sync_em > m) ? s.ultimo_sync_em : m), null);
  const comProblema = sync.filter(s => s.ultimo_ok === false && s.mensagem);
  const nuncaSincronizou = !carregando && sync.length === 0;

  const sincronizar = async () => {
    setSincronizando(true); setResultado(null); setErro(null);
    try {
      const r = await nfseService.sincronizar({ chaveApiId, asRedeId });
      setResultado(r);
      await carregar();
    } catch (e) { setErro(e.message); }
    finally { setSincronizando(false); }
  };

  const baixar = async (n, tipo) => {
    setBaixando(`${n.id}:${tipo}`); setErroBaixar(null);
    try { await (tipo === 'xml' ? nfseService.baixarXml(n) : nfseService.baixarPdf(n)); }
    catch (e) { setErroBaixar({ id: n.id, msg: e.message }); }
    finally { setBaixando(null); }
  };
  const copiar = async (chave) => {
    try { await navigator.clipboard.writeText(chave); setCopiada(chave); setTimeout(() => setCopiada(c => (c === chave ? null : c)), 1500); } catch { /* sem área de transferência */ }
  };

  const nav = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white hover:bg-gray-50';
  const btnAcao = 'inline-flex h-8 items-center gap-1 rounded-md border border-gray-200 bg-white px-2 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50';

  return (
    <div className="space-y-3 p-3 sm:p-4">
      {/* Período + prestador */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div>
            <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-gray-600">Emissão</span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setMes(m => somaMes(m, -1))} aria-label="Mês anterior" className={nav}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
              <span className="w-36 text-center text-sm font-semibold text-gray-900">{MESES[Number(mes.slice(5)) - 1]}/{mes.slice(0, 4)}</span>
              <button type="button" onClick={() => setMes(m => somaMes(m, 1))} aria-label="Próximo mês" className={nav}><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
            </div>
          </div>
          <div className="min-w-0 sm:w-72">
            <label htmlFor="nfse-prestador" className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-gray-600">Prestador</label>
            <select id="nfse-prestador" value={prestador} onChange={e => setPrestador(e.target.value)}
              className="h-9 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 text-sm">
              <option value="">Todos os prestadores</option>
              {prestadores.map(([cnpj, nome]) => <option key={cnpj} value={cnpj}>{nome}</option>)}
            </select>
          </div>
          <div className="min-w-0 sm:w-60">
            <label htmlFor="nfse-etiqueta" className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-gray-600">Etiqueta</label>
            <div className="flex gap-1.5">
              <select id="nfse-etiqueta" value={filtroEtq} onChange={e => setFiltroEtq(e.target.value)}
                className="h-9 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 text-sm">
                <option value="">Todas as notas</option>
                <option value="sem">Sem nenhuma etiqueta</option>
                {etiquetas.length > 0 && (
                  <optgroup label="Com a etiqueta">
                    {etiquetas.map(e => <option key={e.id} value={`com:${e.id}`}>{e.nome}</option>)}
                  </optgroup>
                )}
                {etiquetas.length > 0 && (
                  <optgroup label="Ainda sem a etiqueta">
                    {etiquetas.map(e => <option key={e.id} value={`nao:${e.id}`}>Sem “{e.nome}”</option>)}
                  </optgroup>
                )}
              </select>
              {ehAdmin && (
                <button type="button" onClick={() => setGerenciarEtq(true)} title="Gerenciar etiquetas" aria-label="Gerenciar etiquetas"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50">
                  <Settings2 className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {SITUACOES.map(([k, r]) => (
            <button key={k} type="button" onClick={() => setSituacao(k)} aria-pressed={situacao === k}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ring-1 transition ${situacao === k ? 'bg-teal-600 text-white ring-teal-600' : 'bg-white text-gray-700 ring-gray-200 hover:bg-gray-50'}`}>
              {r} <span className={`tabular-nums ${situacao === k ? 'text-teal-50' : 'text-gray-400'}`}>{contagem[k]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Total + situação da busca na Receita */}
      <div className="flex flex-col gap-2 rounded-xl bg-gray-50 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm text-gray-700">
            <strong className="text-base tabular-nums text-gray-900">{formatCurrency(total)}</strong> em {visiveis.filter(n => n.situacao === 'normal').length} nota(s) de serviço
            {contagem.cancelada > 0 && situacao !== 'normal' && <span className="text-gray-500"> · canceladas fora do total</span>}
          </p>
          <p className="text-xs text-gray-600">
            NFS-e recebidas pela distribuição nacional da Receita.
            {ultimoSync && <span className="ml-1 inline-flex items-center gap-1 font-semibold text-emerald-700"><CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Sincronizado em {dataHoraBR(ultimoSync)}</span>}
          </p>
        </div>
        <button type="button" onClick={sincronizar} disabled={sincronizando}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60">
          {sincronizando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
          {sincronizando ? 'Buscando na Receita…' : 'Sincronizar na Receita'}
        </button>
      </div>

      {resultado && (resultado.empresas || []).some(e => e.ok) && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {resultado.novas ? `${resultado.novas} nota(s) nova(s) encontrada(s).` : 'Nenhuma nota nova na Receita.'}
        </p>
      )}
      {comProblema.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <p className="mb-1 flex items-center gap-1.5 font-semibold"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Empresas sem busca na Receita</p>
          <ul className="space-y-0.5">
            {comProblema.map(s => <li key={s.cliente_id}><strong>{nomeEmpresa.get(s.cliente_id) || 'Empresa'}:</strong> {s.mensagem}</li>)}
          </ul>
        </div>
      )}
      {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}
      {erroEtq && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erroEtq}</p>}

      {/* Lista */}
      {carregando ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Carregando notas de serviço…</div>
      ) : nuncaSincronizou && !notas.length ? (
        <p className="rounded-lg border border-dashed border-gray-200 px-4 py-10 text-center text-sm text-gray-600">
          Ainda não buscamos as notas de serviço desta rede. Clique em <strong>Sincronizar na Receita</strong>.
          <span className="mt-1 block text-xs text-gray-500">Precisa do certificado digital A1 da empresa cadastrado na CCI.</span>
        </p>
      ) : visiveis.length === 0 ? (
        <p className="rounded-lg bg-gray-50 px-4 py-10 text-center text-sm text-gray-600">Nenhuma nota de serviço neste mês com esses filtros.</p>
      ) : (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200">
          <li className={`hidden bg-gray-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-gray-600 md:grid ${COLUNAS} md:gap-3`}>
            <span>Prestador</span><span>Nº NFS-e</span><span>Emissão</span><span className="text-right">Valor</span><span>Situação</span><span className="text-right">Ações</span>
          </li>
          {visiveis.map(n => {
            const abrir = aberta === n.id;
            const marcadas = mapaEtq.get(n.id) || VAZIO;
            const chips = [...marcadas].map(id => etiquetaPorId.get(id)).filter(Boolean)
              .sort((a, b) => (a.ordem - b.ordem) || a.nome.localeCompare(b.nome));
            return (
              <li key={n.id} className={n.situacao !== 'normal' ? 'bg-red-50/30' : ''}>
                <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 ${COLUNAS}`}>
                  <div className="min-w-0">
                  <button type="button" onClick={() => setAberta(abrir ? null : n.id)} aria-expanded={abrir} className="block w-full min-w-0 text-left">
                    <span className="flex items-center gap-1 text-sm font-semibold text-gray-900">
                      <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-gray-400 transition ${abrir ? 'rotate-180' : ''}`} aria-hidden="true" />
                      <span className="truncate">{n.prestador_nome || 'Prestador sem nome'}</span>
                    </span>
                    <span className="block truncate pl-[1.125rem] text-[11px] text-gray-500">
                      {[fmtCnpj(n.prestador_cnpj), multiEmpresa ? nomeEmpresa.get(n.cliente_id) : null, n.descricao_servico].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                  {chips.length > 0 && (
                    <span className="mt-1 flex flex-wrap gap-1 pl-[1.125rem]">
                      {chips.map(e => <ChipEtiqueta key={e.id} etiqueta={e} onRetirar={() => alternarEtiqueta(n, e.id, false)} />)}
                    </span>
                  )}
                  </div>
                  <span className="text-right text-sm font-semibold tabular-nums text-gray-900 md:hidden">{formatCurrency(valorNota(n))}</span>
                  <span className="text-xs tabular-nums text-gray-700 md:text-sm"><span className="md:hidden">Nº </span>{n.numero || '—'}</span>
                  <span className="text-right text-xs tabular-nums text-gray-700 md:text-left md:text-sm">{dataBR(n.data_emissao)}</span>
                  <span className="hidden text-right text-sm font-semibold tabular-nums text-gray-900 md:block">{formatCurrency(valorNota(n))}</span>
                  <span><ChipSituacaoNfse s={n.situacao} /></span>
                  <span className="flex justify-end gap-1">
                    <SeletorEtiquetas etiquetas={etiquetas} marcadas={marcadas} ocupado={gravandoEtq.has(n.id)}
                      onAlternar={(id, ligar) => alternarEtiqueta(n, id, ligar)} ehAdmin={ehAdmin} onGerenciar={() => setGerenciarEtq(true)} />
                    <button type="button" onClick={() => baixar(n, 'xml')} disabled={!!baixando} className={btnAcao} title="Baixar o XML">
                      {baixando === `${n.id}:xml` ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <FileCode2 className="h-3 w-3" aria-hidden="true" />} XML
                    </button>
                    <button type="button" onClick={() => baixar(n, 'pdf')} disabled={!!baixando} className={btnAcao} title="Baixar o PDF (DANFSe) na Receita">
                      {baixando === `${n.id}:pdf` ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <FileText className="h-3 w-3" aria-hidden="true" />} PDF
                    </button>
                  </span>
                </div>
                {erroBaixar?.id === n.id && <p className="px-3 pb-2 text-xs text-red-700">{erroBaixar.msg}</p>}
                {abrir && (
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 border-t border-gray-100 bg-gray-50/60 px-3 py-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                    <Campo rot="Serviço" val={[n.codigo_servico, n.descricao_servico].filter(Boolean).join(' · ') || '—'} />
                    <Campo rot="Município" val={n.municipio || '—'} />
                    <Campo rot="Competência" val={n.data_competencia ? n.data_competencia.split('-').reverse().join('/') : '—'} />
                    <Campo rot="Tomador" val={[n.tomador_nome, fmtCnpj(n.tomador_doc)].filter(Boolean).join(' · ') || '—'} />
                    <Campo rot="Valor do serviço" val={n.valor_servico != null ? formatCurrency(n.valor_servico) : '—'} />
                    <Campo rot="ISS" val={n.valor_iss != null ? `${formatCurrency(n.valor_iss)}${n.iss_retido ? ' · retido' : ''}` : (n.iss_retido ? 'retido' : '—')} />
                    <Campo rot="Retenções" val={n.valor_retencoes != null ? formatCurrency(n.valor_retencoes) : '—'} />
                    <Campo rot="Valor líquido" val={n.valor_liquido != null ? formatCurrency(n.valor_liquido) : '—'} />
                    {n.situacao !== 'normal' && <Campo rot={n.situacao === 'substituida' ? 'Substituída em' : 'Cancelada em'} val={dataBR(n.situacao_em)} />}
                    <div className="min-w-0 sm:col-span-2 lg:col-span-3">
                      <dt className="text-gray-500">Chave de acesso</dt>
                      <dd className="flex items-center gap-1.5 font-mono text-[11px] text-gray-800">
                        <span className="break-all">{n.chave}</span>
                        <button type="button" onClick={() => copiar(n.chave)} className="shrink-0 rounded p-1 text-gray-500 hover:bg-gray-200 hover:text-gray-800" aria-label="Copiar a chave de acesso">
                          {copiada === n.chave ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                        </button>
                      </dd>
                    </div>
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {ehAdmin && (
        <ModalGerenciarEtiquetas open={gerenciarEtq} onClose={() => setGerenciarEtq(false)} etiquetas={etiquetas} onMudou={aposMudarCatalogo} />
      )}
    </div>
  );
}

function Campo({ rot, val }) {
  return (
    <div className="min-w-0">
      <dt className="text-gray-500">{rot}</dt>
      <dd className="truncate font-semibold text-gray-800" title={typeof val === 'string' ? val : undefined}>{val}</dd>
    </div>
  );
}
