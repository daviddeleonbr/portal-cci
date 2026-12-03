import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Wallet, Loader2, AlertCircle, RefreshCw, ArrowDownToLine, ArrowUpFromLine, Calendar, Building2,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Modal from '../components/ui/Modal';
import * as clientesService from '../services/clientesService';
import * as mapService from '../services/mapeamentoService';
import * as qualityApi from '../services/qualityApiService';
import * as autosystemService from '../services/autosystemService';
import * as contasBancariasService from '../services/clienteContasBancariasService';
import { formatCurrency } from '../utils/format';
import { useAnonimizador } from '../services/anonimizarService';
import SeletorRedeBPO from '../components/ui/SeletorRedeBPO';

function toLocalDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function ontemStr() {
  const d = new Date(); d.setDate(d.getDate() - 1);
  return toLocalDateStr(d);
}
function formatDataBR(s) {
  if (!s) return '—';
  const [y, m, d] = String(s).split('-');
  return y && m && d ? `${d}/${m}/${y}` : s;
}

function resolvePessoa(m, mapaClientesQ, mapaFornecedores) {
  const t = String(m?.tipoPessoa || '').trim().toUpperCase();
  const pessoaId = m?.pessoaCodigo ?? m?.codigoPessoa ?? m?.clienteCodigo ?? m?.fornecedorCodigo ?? m?.funcionarioCodigo ?? null;
  const cnpjGen = m?.cpfCnpj || m?.cpfCnpjPessoa || '';

  const extrairRazao = (reg) => reg
    ? (reg.razao || reg.razaoSocial || reg.fantasia || reg.nomeFantasia || reg.nome || reg.descricao || '')
    : '';
  const extrairCnpj = (reg) => reg
    ? (reg.cnpjCpf || reg.cpfCnpj || reg.cnpj || reg.cpf || '')
    : '';

  if (t === 'C' || t === 'CLIENTE') {
    const reg = mapaClientesQ?.get(pessoaId);
    return { tipo: 'Cliente', razao: extrairRazao(reg) || m.nomeCliente || '', cnpj: extrairCnpj(reg) || m.clienteCpfCnpj || cnpjGen || '', codigo: pessoaId };
  }
  if (t === 'F' || t === 'FORNECEDOR') {
    const reg = mapaFornecedores?.get(pessoaId);
    return { tipo: 'Fornecedor', razao: extrairRazao(reg) || m.nomeFornecedor || '', cnpj: extrairCnpj(reg) || m.fornecedorCpfCnpj || cnpjGen || '', codigo: pessoaId };
  }
  if (t === 'FU' || t === 'FUNCIONARIO') {
    return { tipo: 'Funcionário', razao: m.nomeFuncionario || '', cnpj: cnpjGen || '', codigo: pessoaId };
  }
  return { tipo: '', razao: m?.razaoSocial || '', cnpj: cnpjGen || '', codigo: null };
}

function sanitizarCnpj(s) {
  if (!s) return '';
  const str = String(s).trim();
  if (!str) return '';
  if (/^[0.\-/\s]+$/.test(str)) return '';
  return str;
}

// Saldo "depois do movimento" que a API manda com mostraSaldo=true. É lançado em
// lote/retro-datado — só o do ÚLTIMO movimento do período é confiável (mesma
// regra da Composição do saldo do Fluxo de Caixa, que bate com a Quality).
const DIAS_SEMANA_NOME = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function saldoDepoisApi(m) {
  const v = m?.saldoPosterior ?? m?.saldoApos ?? m?.saldoAtual ?? m?.saldo ?? m?.saldoConta;
  return v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
}

export default function BpoCaixaAdministrativo() {
  const { labelEmpresa } = useAnonimizador();
  const [clientes, setClientes] = useState([]);
  const [chavesApi, setChavesApi] = useState([]);
  const [redesAutosystem, setRedesAutosystem] = useState([]);
  const [redeSel, setRedeSel] = useState(null);
  const redeId = redeSel?.tipo === 'webposto' ? redeSel.id : '';
  const [empresaSel, setEmpresaSel] = useState(''); // '' = todas as empresas da rede
  const [dataInicial, setDataInicial] = useState(ontemStr());
  const [dataFinal, setDataFinal] = useState(ontemStr());
  const [loading, setLoading] = useState(true);
  const [loadingDados, setLoadingDados] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState({ atual: 0, total: 0, mensagem: '' });
  const [movimentos, setMovimentos] = useState([]);
  const [planoContas, setPlanoContas] = useState([]);
  const [contas, setContas] = useState([]);
  const [clientesQuality, setClientesQuality] = useState([]);
  const [fornecedoresQuality, setFornecedoresQuality] = useState([]);
  const [contasClassificadas, setContasClassificadas] = useState([]);
  const [carregado, setCarregado] = useState(false);
  const [error, setError] = useState(null);
  const [detalheMov, setDetalheMov] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const [lista, chs, redesAS] = await Promise.all([
          clientesService.listarClientes(),
          mapService.listarChavesApi(),
          autosystemService.listarRedes().catch(() => []),
        ]);
        const clientesValidos = (lista || []).filter(c =>
          (c.usa_webposto && c.chave_api_id && c.empresa_codigo) ||
          (c.as_rede_id && c.empresa_codigo != null)
        );
        setClientes(clientesValidos);
        const idsWb = new Set(clientesValidos.filter(c => c.chave_api_id).map(c => c.chave_api_id));
        setChavesApi((chs || []).filter(ch => ch.ativo !== false && idsWb.has(ch.id)));
        const idsAS = new Set(clientesValidos.filter(c => c.as_rede_id).map(c => c.as_rede_id));
        setRedesAutosystem((redesAS || []).filter(r => idsAS.has(r.id)));
      } catch (err) { setError(err.message); }
      finally { setLoading(false); }
    })();
  }, []);

  const contagensPorRede = useMemo(() => {
    const m = new Map();
    clientes.forEach(c => {
      const key = c.chave_api_id || c.as_rede_id;
      if (!key) return;
      m.set(key, (m.get(key) || 0) + 1);
    });
    return m;
  }, [clientes]);

  const empresasDaRede = useMemo(() => {
    if (!redeSel) return [];
    return clientes
      .filter(c => {
        if (c.status === 'inativo') return false;
        if (redeSel.tipo === 'webposto') return c.chave_api_id === redeSel.id;
        if (redeSel.tipo === 'autosystem') return c.as_rede_id === redeSel.id;
        return false;
      })
      .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
  }, [redeSel, clientes]);

  // Trocar de rede zera a empresa escolhida.
  useEffect(() => { setEmpresaSel(''); }, [redeSel]);

  useEffect(() => {
    setCarregado(false);
    setMovimentos([]);
  }, [redeSel, empresaSel, dataInicial, dataFinal]);

  const carregar = useCallback(async () => {
    if (redeSel?.tipo === 'autosystem') {
      setError('Caixa Administrativo para redes Autosystem ainda não está disponível.');
      return;
    }
    if (!redeId || empresasDaRede.length === 0) { setError('Selecione uma rede com empresas Webposto ativas.'); return; }
    if (!dataInicial || !dataFinal) { setError('Informe o período.'); return; }
    if (dataInicial > dataFinal) { setError('Data inicial não pode ser maior que a final.'); return; }
    const alvo = empresaSel ? empresasDaRede.filter(e => e.id === empresaSel) : empresasDaRede;
    setLoadingDados(true);
    setError(null);
    try {
      const chaves = await mapService.listarChavesApi();
      const chave = chaves.find(c => c.id === redeId);
      if (!chave) throw new Error('Chave API da rede não encontrada');

      // Catálogos (são por rede, não por empresa — busca uma vez só)
      setLoadingProgress({ atual: 0, total: alvo.length + 1, mensagem: 'Carregando catálogos da rede...' });
      const [plano, ctas, cliQ, forn, classif] = await Promise.all([
        qualityApi.buscarPlanoContasGerencial(chave.chave).catch(() => []),
        qualityApi.buscarContas(chave.chave).catch(() => []),
        qualityApi.buscarClientesQuality(chave.chave).catch(() => []),
        qualityApi.buscarFornecedoresQuality(chave.chave).catch(() => []),
        contasBancariasService.listarPorRede(redeId).catch(() => []),
      ]);

      // Movimentos por empresa em paralelo
      let atual = 0;
      const movsPorEmpresa = await Promise.all(alvo.map(async (emp) => {
        const filtros = { dataInicial, dataFinal, empresaCodigo: emp.empresa_codigo };
        const m = await qualityApi.buscarMovimentoConta(chave.chave, filtros).catch(() => []);
        atual++;
        setLoadingProgress({ atual, total: alvo.length, mensagem: `${emp.nome}: ${m?.length || 0} movimentos` });
        return (m || []).map((mv, ordem) => ({
          ...mv,
          _ordem: ordem, // ordem original da API (desempate dentro do mesmo dia)
          _empresaId: emp.id,
          _empresaNome: labelEmpresa(emp),
          _empresaCnpj: emp.cnpj,
          empresaCodigo: Number(emp.empresa_codigo),
        }));
      }));

      setMovimentos(movsPorEmpresa.flat());
      setPlanoContas(plano || []);
      setContas(ctas || []);
      setClientesQuality(cliQ || []);
      setFornecedoresQuality(forn || []);
      setContasClassificadas(classif || []);
      setCarregado(true);
    } catch (err) {
      setError('Erro ao carregar movimentos: ' + err.message);
    } finally {
      setLoadingDados(false);
    }
  }, [redeSel, redeId, empresaSel, empresasDaRede, dataInicial, dataFinal, labelEmpresa]);

  const mapaPlanoContas = useMemo(() => {
    const m = new Map();
    planoContas.forEach(p => m.set(p.planoContaGerencialCodigo || p.codigo, p));
    return m;
  }, [planoContas]);

  const mapaContas = useMemo(() => {
    const m = new Map();
    contas.forEach(c => m.set(c.contaCodigo ?? c.codigo, c));
    return m;
  }, [contas]);

  const mapaClientesQ = useMemo(() => {
    const m = new Map();
    clientesQuality.forEach(c => {
      const id = c.clienteCodigo ?? c.codigo ?? c.id;
      if (id != null) m.set(id, c);
    });
    return m;
  }, [clientesQuality]);

  const mapaFornecedores = useMemo(() => {
    const m = new Map();
    fornecedoresQuality.forEach(f => {
      const id = f.fornecedorCodigo ?? f.codigo ?? f.id;
      if (id != null) m.set(id, f);
    });
    return m;
  }, [fornecedoresQuality]);

  // Apenas contas classificadas como 'caixa' e ativas
  const contasCaixa = useMemo(() => {
    const m = new Map();
    contasClassificadas.forEach(c => {
      if (c.ativo !== false && contasBancariasService.TIPOS_PARA_CAIXA_ADMIN.includes(c.tipo)) {
        m.set(Number(c.conta_codigo), c);
      }
    });
    return m;
  }, [contasClassificadas]);

  // Um bloco por (empresa, conta caixa): saldo anterior + lançamentos em ordem
  // de data com saldo composto (saldo anterior + entradas − saídas, linha a linha).
  //   saldo final    = saldo da API no ÚLTIMO movimento do período (confiável)
  //   saldo anterior = saldo final − (entradas − saídas)
  // Sem saldo da API em nenhum movimento da conta → saldo anterior 0 (sinalizado).
  const contasComMovimento = useMemo(() => {
    const blocos = new Map();
    movimentos.forEach(m => {
      if (!contasCaixa.has(Number(m.contaCodigo))) return;
      const k = `${m._empresaId}|${Number(m.contaCodigo)}`;
      let b = blocos.get(k);
      if (!b) {
        const conta = mapaContas.get(m.contaCodigo);
        b = {
          chave: k,
          empresaId: m._empresaId,
          empresaNome: m._empresaNome,
          contaCodigo: Number(m.contaCodigo),
          contaNome: conta?.descricao || conta?.nome || conta?.contaDescricao || `Caixa #${m.contaCodigo}`,
          brutos: [],
        };
        blocos.set(k, b);
      }
      b.brutos.push(m);
    });

    return Array.from(blocos.values()).map(b => {
      // Separado por DIA (datas em ordem) e, dentro do dia, na ordem de LANÇAMENTO
      // (do primeiro ao último): o código do movimento é a sequência em que foi
      // lançado no ERP. Sem código, cai na ordem da API.
      const codigoDe = (m) => {
        const c = Number(m.movimentoContaCodigo ?? m.codigo);
        return Number.isFinite(c) ? c : null;
      };
      const ordenados = [...b.brutos].sort((x, y) => {
        const porData = String(x.dataMovimento || '').slice(0, 10).localeCompare(String(y.dataMovimento || '').slice(0, 10));
        if (porData) return porData;
        const cx = codigoDe(x), cy = codigoDe(y);
        if (cx != null && cy != null && cx !== cy) return cx - cy;
        return x._ordem - y._ordem;
      });
      const lancs = ordenados.map(m => {
        const plano = mapaPlanoContas.get(m.planoContaGerencialCodigo);
        const isCredito = m.tipo === 'Crédito' || m.tipo === 'Credito' || m.tipo === 'C';
        const pessoa = resolvePessoa(m, mapaClientesQ, mapaFornecedores);
        return {
          id: `${m._empresaId}-${m.movimentoContaCodigo ?? m.codigo ?? m._ordem}`,
          empresaId: m._empresaId,
          empresaNome: m._empresaNome,
          empresaCnpj: m._empresaCnpj,
          data: String(m.dataMovimento || '').slice(0, 10),
          descricao: (m.descricao || '').trim() || '—',
          documento: m.documento || m.numeroDocumento || '',
          tipo: isCredito ? 'credito' : 'debito',
          valor: Math.abs(Number(m.valor || 0)),
          planoCodigo: m.planoContaGerencialCodigo,
          planoNome: plano?.planoContaGerencialNome || plano?.nome || plano?.descricao || '—',
          contaCodigo: b.contaCodigo,
          contaNome: b.contaNome,
          pessoaTipo: pessoa.tipo,
          pessoaRazao: pessoa.razao,
          pessoaCnpj: sanitizarCnpj(pessoa.cnpj),
          saldoApi: saldoDepoisApi(m),
        };
      });
      const entradas = lancs.reduce((s, l) => s + (l.tipo === 'credito' ? l.valor : 0), 0);
      const saidas = lancs.reduce((s, l) => s + (l.tipo === 'debito' ? l.valor : 0), 0);
      const ultimoComSaldo = [...lancs].reverse().find(l => l.saldoApi != null);
      const semSaldoApi = !ultimoComSaldo;
      const saldoFinalApi = ultimoComSaldo
        // saldo final = saldo do último movimento com saldo + o que veio depois dele
        ? ultimoComSaldo.saldoApi + lancs.slice(lancs.indexOf(ultimoComSaldo) + 1)
          .reduce((s, l) => s + (l.tipo === 'credito' ? l.valor : -l.valor), 0)
        : null;
      const saldoAnterior = saldoFinalApi != null ? saldoFinalApi - (entradas - saidas) : 0;
      let corrente = saldoAnterior;
      const linhas = lancs.map(l => {
        corrente += l.tipo === 'credito' ? l.valor : -l.valor;
        return { ...l, saldo: corrente };
      });
      // Agrupa por dia: entradas, saídas e saldo no fim do dia.
      const dias = [];
      linhas.forEach(l => {
        let d = dias[dias.length - 1];
        if (!d || d.data !== l.data) { d = { data: l.data, linhas: [], entradas: 0, saidas: 0, saldo: 0 }; dias.push(d); }
        d.linhas.push(l);
        if (l.tipo === 'credito') d.entradas += l.valor; else d.saidas += l.valor;
        d.saldo = l.saldo;
      });
      return { ...b, linhas, dias, entradas, saidas, saldoAnterior, saldoFinal: corrente, semSaldoApi };
    }).sort((a, b) => (a.empresaNome || '').localeCompare(b.empresaNome || '')
      || (a.contaNome || '').localeCompare(b.contaNome || ''));
  }, [movimentos, contasCaixa, mapaContas, mapaPlanoContas, mapaClientesQ, mapaFornecedores]);

  const variasEmpresas = new Set(contasComMovimento.map(b => b.empresaId)).size > 1;

  if (loading) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-blue-500" /></div>;
  }

  const lblFiltro = 'block text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1';
  const inpFiltro = 'w-full h-10 rounded-lg border border-gray-200 bg-white px-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-gray-50 disabled:text-gray-400';

  return (
    <div>
      <PageHeader title="Caixa Administrativo" description="Movimento do período nas contas caixa, por conta, com saldo anterior e saldo composto" />

      {/* Filtros: rede, empresa (opcional) e período */}
      <div className="bg-white rounded-xl border border-gray-200/60 p-4 mb-4 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_150px_150px_auto] gap-3 items-end">
          <div>
            <label className={lblFiltro}>Rede</label>
            <SeletorRedeBPO
              chavesApi={chavesApi}
              redesAutosystem={redesAutosystem}
              contagensPorRede={contagensPorRede}
              value={redeSel}
              onChange={setRedeSel}
            />
          </div>
          <div>
            <label className={lblFiltro}>Empresa <span className="normal-case font-normal text-gray-400">(opcional)</span></label>
            <select value={empresaSel} onChange={e => setEmpresaSel(e.target.value)} disabled={!redeSel} className={inpFiltro}>
              <option value="">Todas as empresas</option>
              {empresasDaRede.map(e => <option key={e.id} value={e.id}>{labelEmpresa(e)}</option>)}
            </select>
          </div>
          <div>
            <label className={lblFiltro}>De</label>
            <input type="date" value={dataInicial} onChange={(e) => setDataInicial(e.target.value)} className={inpFiltro} />
          </div>
          <div>
            <label className={lblFiltro}>Até</label>
            <input type="date" value={dataFinal} onChange={(e) => setDataFinal(e.target.value)} className={inpFiltro} />
          </div>
          <button onClick={carregar} disabled={!redeSel || loadingDados}
            className="flex items-center justify-center gap-2 h-10 rounded-lg bg-blue-600 hover:bg-blue-700 px-5 text-sm font-semibold text-white shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
            {loadingDados ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Carregar
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg bg-red-50 border border-red-200 p-3 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 text-red-500 flex-shrink-0 mt-0.5" />
          <p className="text-xs text-red-700">{error}</p>
        </div>
      )}

      {!redeId ? (
        <div className="bg-white rounded-2xl border border-gray-200/60 px-6 py-16 text-center shadow-sm">
          <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center mx-auto mb-4 shadow-lg shadow-blue-500/20">
            <Wallet className="h-7 w-7 text-white" />
          </div>
          <p className="text-sm font-semibold text-gray-900 mb-1">Selecione a rede e o período</p>
          <p className="text-xs text-gray-500 max-w-md mx-auto">
            Aparecem os lançamentos das contas marcadas como <strong>Conta caixa</strong> em Cadastros &gt; Clientes.
          </p>
        </div>
      ) : loadingDados ? (
        <div className="bg-white rounded-2xl border border-gray-200/60 px-6 py-16 text-center shadow-sm">
          <Loader2 className="h-7 w-7 text-blue-500 animate-spin mx-auto mb-3" />
          <p className="text-sm font-medium text-gray-800 mb-1">{loadingProgress.mensagem || 'Carregando...'}</p>
          <p className="text-[11px] text-gray-400">{loadingProgress.atual} de {loadingProgress.total}</p>
        </div>
      ) : !carregado ? (
        <div className="bg-white rounded-2xl border border-gray-200/60 px-6 py-16 text-center shadow-sm">
          <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center mx-auto mb-4 shadow-lg shadow-blue-500/20">
            <Calendar className="h-7 w-7 text-white" />
          </div>
          <p className="text-sm font-semibold text-gray-900 mb-1">Clique em "Carregar" para buscar os movimentos</p>
        </div>
      ) : contasCaixa.size === 0 ? (
        <div className="bg-white rounded-2xl border border-amber-200/60 px-6 py-16 text-center shadow-sm">
          <AlertCircle className="h-8 w-8 text-amber-500 mx-auto mb-2" />
          <p className="text-sm font-semibold text-gray-900 mb-1">Nenhuma conta classificada como "Conta caixa"</p>
          <p className="text-xs text-gray-500 max-w-md mx-auto">
            Nesta rede nenhuma conta foi marcada como <strong>Conta caixa</strong>. Ajuste em <strong>Cadastros &gt; Clientes &gt; Classificar contas bancárias</strong>.
          </p>
        </div>
      ) : contasComMovimento.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-200/60 px-6 py-16 text-center shadow-sm">
          <AlertCircle className="h-8 w-8 text-gray-300 mx-auto mb-2" />
          <p className="text-sm text-gray-600">Nenhum movimento encontrado nas contas caixa no período.</p>
        </div>
      ) : (
        <div className="space-y-5">
          {contasComMovimento.map(b => (
            <div key={b.chave} className="bg-white rounded-2xl border border-gray-200/60 shadow-sm overflow-hidden">
              <div className="px-5 py-3 border-b border-gray-100 flex flex-wrap items-center gap-x-3 gap-y-1">
                <Wallet className="h-4 w-4 text-blue-500" />
                <h3 className="text-sm font-semibold text-gray-800">{b.contaNome}</h3>
                {variasEmpresas && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-gray-500">
                    <Building2 className="h-3 w-3" /> {b.empresaNome}
                  </span>
                )}
                <span className="ml-auto text-[11px] text-gray-400">{b.linhas.length} lançamento{b.linhas.length !== 1 ? 's' : ''}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50/60 border-b border-gray-100 text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                      <th className="text-left px-5 py-2.5 w-[110px]">Data</th>
                      <th className="text-left px-3 py-2.5">Histórico</th>
                      <th className="text-left px-3 py-2.5">Conta</th>
                      <th className="text-right px-3 py-2.5 w-[140px]">Entrada</th>
                      <th className="text-right px-3 py-2.5 w-[140px]">Saída</th>
                      <th className="text-right px-5 py-2.5 w-[150px]">Saldo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    <tr className="bg-blue-50/30">
                      <td className="px-5 py-2 text-[12px] text-gray-500 font-mono">{formatDataBR(dataInicial)}</td>
                      <td className="px-3 py-2 text-[12px] font-semibold text-gray-700" colSpan={4}>
                        Saldo anterior
                        {b.semSaldoApi && <span className="ml-2 font-normal text-amber-600" title="A API não informou o saldo desta conta no período; o saldo composto parte de zero.">(sem saldo informado pela API — considerado 0)</span>}
                      </td>
                      <td className={`px-5 py-2 text-right font-mono tabular-nums text-[12.5px] font-semibold ${b.saldoAnterior < 0 ? 'text-red-600' : 'text-gray-800'}`}>{formatCurrency(b.saldoAnterior)}</td>
                    </tr>
                    {b.dias.map(d => (
                      <React.Fragment key={d.data}>
                        <tr className="bg-gray-50 border-t border-gray-200">
                          <td className="px-5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-600" colSpan={6}>
                            <span className="inline-flex items-center gap-1.5"><Calendar className="h-3 w-3 text-gray-400" />{formatDataBR(d.data)} · {DIAS_SEMANA_NOME[new Date(`${d.data}T00:00:00`).getDay()] || ''}</span>
                          </td>
                        </tr>
                        {d.linhas.map(l => (
                          <tr key={l.id} onClick={() => setDetalheMov(l)} className="hover:bg-gray-50/70 cursor-pointer">
                            <td className="px-5 py-2 text-[12px] text-gray-600 font-mono whitespace-nowrap">{formatDataBR(l.data)}</td>
                            <td className="px-3 py-2 text-[12.5px] text-gray-800">
                              <span className="line-clamp-2">{l.descricao}</span>
                              {l.documento && <span className="text-[10.5px] text-gray-400 font-mono">Doc. {l.documento}</span>}
                            </td>
                            <td className="px-3 py-2 text-[12px] text-gray-600">{l.planoNome}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-[12.5px] text-emerald-700">{l.tipo === 'credito' ? formatCurrency(l.valor) : ''}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-[12.5px] text-red-600">{l.tipo === 'debito' ? formatCurrency(l.valor) : ''}</td>
                            <td className={`px-5 py-2 text-right font-mono tabular-nums text-[12.5px] ${l.saldo < 0 ? 'text-red-600' : 'text-gray-800'}`}>{formatCurrency(l.saldo)}</td>
                          </tr>
                        ))}
                        <tr className="bg-blue-50/40 text-[12px] font-semibold">
                          <td className="px-5 py-2 text-gray-700" colSpan={3}>Total do dia {formatDataBR(d.data)}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">{d.entradas ? formatCurrency(d.entradas) : '—'}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-red-600">{d.saidas ? formatCurrency(d.saidas) : '—'}</td>
                          <td className={`px-5 py-2 text-right font-mono tabular-nums ${d.saldo < 0 ? 'text-red-600' : 'text-gray-900'}`} title="Saldo no fim do dia">{formatCurrency(d.saldo)}</td>
                        </tr>
                      </React.Fragment>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-gray-200 bg-gray-50/60 text-[12.5px] font-semibold">
                      <td className="px-5 py-2.5 text-gray-700" colSpan={3}>Total do período</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">{formatCurrency(b.entradas)}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-red-600">{formatCurrency(b.saidas)}</td>
                      <td className={`px-5 py-2.5 text-right font-mono tabular-nums ${b.saldoFinal < 0 ? 'text-red-600' : 'text-gray-900'}`}>{formatCurrency(b.saldoFinal)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      <ModalDetalheMovimento mov={detalheMov} onClose={() => setDetalheMov(null)} />
    </div>
  );
}

function ModalDetalheMovimento({ mov, onClose }) {
  if (!mov) return null;
  const isCredito = mov.tipo === 'credito';
  return (
    <Modal open={!!mov} onClose={onClose} title="Detalhes do movimento" size="md">
      <div className="space-y-3">
        <div className={`rounded-lg border px-4 py-3 ${
          isCredito ? 'border-emerald-200 bg-emerald-50/50' : 'border-red-200 bg-red-50/50'
        }`}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider ${
                isCredito ? 'text-emerald-700' : 'text-red-700'
              }`}>
                {isCredito ? <ArrowDownToLine className="h-3 w-3" /> : <ArrowUpFromLine className="h-3 w-3" />}
                {isCredito ? 'Entrada' : 'Saída'}
              </p>
              <p className={`text-2xl font-bold font-mono tabular-nums leading-none mt-1 ${
                isCredito ? 'text-emerald-700' : 'text-red-700'
              }`}>
                {isCredito ? '+' : '-'}{formatCurrency(mov.valor)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-gray-500 uppercase tracking-wider">Data</p>
              <p className="text-sm font-semibold text-gray-900 font-mono">{formatDataBR(mov.data)}</p>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-gray-200 divide-y divide-gray-100">
          <DetalheLinha label="Empresa" valor={mov.empresaNome || '—'} hint={mov.empresaCnpj || null} />
          <DetalheLinha label="Caixa" valor={mov.contaNome}
            hint={mov.contaCodigo != null ? `#${mov.contaCodigo}` : null} />
          <DetalheLinha label="Descrição" valor={mov.descricao} />
          <DetalheLinha label="Conta gerencial" valor={mov.planoNome}
            hint={mov.planoCodigo != null ? `#${mov.planoCodigo}` : null} />
          <DetalheLinha label={mov.pessoaTipo || 'Pessoa'} valor={mov.pessoaRazao || '—'}
            hint={mov.pessoaCnpj || null} />
          <DetalheLinha label="Documento" valor={mov.documento || '—'} mono />
          {mov.saldoAnterior != null && (
            <DetalheLinha label="Saldo anterior" valor={formatCurrency(Number(mov.saldoAnterior))} mono />
          )}
        </div>
      </div>
    </Modal>
  );
}

function DetalheLinha({ label, valor, hint, mono }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2">
      <span className="text-[11px] text-gray-500 uppercase tracking-wider flex-shrink-0">{label}</span>
      <div className="text-right min-w-0 flex-1">
        <p className={`text-[13px] text-gray-800 truncate ${mono ? 'font-mono tabular-nums' : ''}`}>{valor}</p>
        {hint && <p className="text-[10px] text-gray-400 font-mono leading-tight">{hint}</p>}
      </div>
    </div>
  );
}
