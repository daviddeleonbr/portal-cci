import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Wallet, Loader2, AlertCircle, RefreshCw, ArrowDownToLine, ArrowUpFromLine, Calendar, Building2, ChevronDown, Check,
  CheckCircle2, Link2, X, FileText, Layers,
} from 'lucide-react';
import * as conciliacaoService from '../services/caixaAdmConciliacaoService';
import { getAdminSession, getClienteSession } from '../lib/auth';
import { buscarChaveApi } from '../hooks/useChaveApi';
import PageHeader from '../components/ui/PageHeader';
import AbasPagina from '../components/ui/AbasPagina';
import VidroLiquido from '../components/ui/VidroLiquido';
import Modal from '../components/ui/Modal';
import * as clientesService from '../services/clientesService';
import * as mapService from '../services/mapeamentoService';
import * as qualityApi from '../services/qualityApiService';
import * as autosystemService from '../services/autosystemService';
import * as contasBancariasService from '../services/clienteContasBancariasService';
import { formatCurrency } from '../utils/format';
import { useAnonimizador } from '../services/anonimizarService';
import SeletorRedeBPO from '../components/ui/SeletorRedeBPO';
import { detalharSangrias, agruparConciliacoesPorDeposito, agruparEntradasPorTurno, agruparLinhasPorTurno, chaveTurno, filtrarNaoConciliados } from '../utils/caixaAdministrativo';

function toLocalDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function somarDias(s, n) {
  const d = new Date(`${s}T00:00:00`); d.setDate(d.getDate() + n);
  return toLocalDateStr(d);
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

// portal='cliente': mesma tela no portal do cliente (Webposto), rede fixa = a do login,
// empresas = as liberadas para o usuário; o cliente só desfaz conciliações feitas por
// clientes (as da CCI ficam travadas) — regra garantida pela RLS (migration 260).
export default function BpoCaixaAdministrativo({ portal = 'admin' }) {
  const ehCliente = portal === 'cliente';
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
  // Contas caixa escolhidas no filtro ([] = todas). Filtra na tela, sem recarregar.
  const [contasSel, setContasSel] = useState([]);
  const [carregandoContas, setCarregandoContas] = useState(false);
  // Conciliação: entradas × saídas de UMA conta caixa (bloco). Seleção vale só dentro do bloco.
  const [conciliacoes, setConciliacoes] = useState([]);
  const [selecao, setSelecao] = useState({ bloco: null, chaves: [] });
  const [conciliando, setConciliando] = useState(false);
  // Conciliação destacada em amarelo na tabela (clique numa linha conciliada)
  const [destaque, setDestaque] = useState(null);
  // Visão: extrato da conta (padrão) ou relatório das conciliações agrupadas por depósito
  const [visao, setVisao] = useState('extrato');
  // Sangrias: 'sangria' = uma linha por sangria; 'turno' = a transferência do turno numa linha.
  // Vale p/ o Extrato e o relatório; no Extrato também define como a conciliação é gravada
  // (cada sangria ou o turno inteiro, chave m:<movimento>).
  const [modoSangria, setModoSangria] = useState('sangria');
  // Extrato só com o que falta conciliar (filtro de tela, não recarrega)
  const [soPendentes, setSoPendentes] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        if (ehCliente) {
          const sessao = getClienteSession();
          const id = sessao?.chaveApi?.id;
          if (!id) throw new Error('O Caixa Administrativo está disponível só para redes Webposto.');
          const chave = await buscarChaveApi(id);
          const emps = (sessao.clientesRede || []).filter(c => c.chave_api_id === id && c.empresa_codigo != null);
          setClientes(emps);
          setChavesApi(chave ? [{ id, nome: sessao.chaveApi.nome, chave, ativo: true }] : []);
          setRedeSel({ tipo: 'webposto', id, nome: sessao.chaveApi.nome });
          return;
        }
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
  }, [ehCliente]);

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

  // Trocar de rede zera a empresa e as contas escolhidas.
  useEffect(() => { setEmpresaSel(''); setContasSel([]); }, [redeSel]);

  // Contas caixa da rede já no filtro (antes do "Carregar"): classificação da CCI
  // (Cadastros > Empresas, por rede) + catálogo CONTA da Quality p/ saber a empresa
  // de cada conta e o nome dela no Webposto.
  useEffect(() => {
    const chave = chavesApi.find(c => c.id === redeId)?.chave;
    if (!redeId || !chave) { setContasClassificadas([]); setContas([]); return undefined; }
    let vivo = true;
    setCarregandoContas(true);
    Promise.all([
      contasBancariasService.listarPorRede(redeId).catch(() => []),
      qualityApi.buscarContas(chave).catch(() => []),
    ]).then(([classif, ctas]) => {
      if (!vivo) return;
      setContasClassificadas(classif || []);
      setContas(ctas || []);
    }).finally(() => { if (vivo) setCarregandoContas(false); });
    return () => { vivo = false; };
  }, [redeId, chavesApi]);

  useEffect(() => {
    setCarregado(false);
    setMovimentos([]);
    setConciliacoes([]);
    setSelecao({ bloco: null, chaves: [] });
    setDestaque(null);
  }, [redeSel, empresaSel, dataInicial, dataFinal, contasSel]); // contas entram na busca: trocar pede novo "Carregar"

  // Conciliações que tocam o período, de todas as contas caixa da rede.
  const recarregarConciliacoes = useCallback(async (classif) => {
    const contaCodigos = (classif || [])
      .filter(c => c.ativo !== false && contasBancariasService.TIPOS_PARA_CAIXA_ADMIN.includes(c.tipo))
      .map(c => Number(c.conta_codigo));
    const lista = await conciliacaoService.listarPorPeriodo({ chaveApiId: redeId, contaCodigos, de: dataInicial, ate: dataFinal });
    setConciliacoes(lista);
    // conciliação desfeita some do destaque
    setDestaque(d => (d && lista.some(c => c.id === d) ? d : null));
  }, [redeId, dataInicial, dataFinal]);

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
      const chave = chavesApi.find(c => c.id === redeId && c.chave)
        || (ehCliente ? null : (await mapService.listarChavesApi()).find(c => c.id === redeId));
      if (!chave) throw new Error('Chave API da rede não encontrada');

      // Catálogos (são por rede, não por empresa — busca uma vez só)
      setLoadingProgress({ atual: 0, total: alvo.length + 1, mensagem: 'Carregando catálogos da rede...' });
      const [plano, ctas, cliQ, forn, classif, funcs] = await Promise.all([
        qualityApi.buscarPlanoContasGerencial(chave.chave).catch(() => []),
        qualityApi.buscarContas(chave.chave).catch(() => []),
        qualityApi.buscarClientesQuality(chave.chave).catch(() => []),
        qualityApi.buscarFornecedoresQuality(chave.chave).catch(() => []),
        contasBancariasService.listarPorRede(redeId).catch(() => []),
        qualityApi.buscarFuncionarios(chave.chave).catch(() => []),
      ]);
      const nomesFuncionarios = new Map((funcs || []).map(f => [String(f.funcionarioCodigo ?? f.codigo), f.nome]));

      // Só as contas caixa escolhidas no filtro (nenhuma = todas as contas caixa da rede).
      // A conta é da empresa que a Quality informa; sem essa info, consulta em todas as empresas-alvo.
      const empresaDaConta = new Map((ctas || []).map(c => [Number(c.contaCodigo ?? c.codigo), c.empresaCodigo != null ? Number(c.empresaCodigo) : null]));
      const contasCaixaRede = (classif || [])
        .filter(c => c.ativo !== false && contasBancariasService.TIPOS_PARA_CAIXA_ADMIN.includes(c.tipo))
        .map(c => Number(c.conta_codigo));
      const ehDaEmpresa = (c, emp) => { const e = empresaDaConta.get(c); return e == null || e === Number(emp.empresa_codigo); };
      // Marcadas que valem para as empresas-alvo (mesma regra do seletor: se nenhuma vale, é "todas")
      const marcadas = contasCaixaRede.filter(c => contasSel.includes(c) && alvo.some(emp => ehDaEmpresa(c, emp)));
      const escolhidas = marcadas.length ? marcadas : contasCaixaRede;
      const contasDaEmpresa = (emp) => escolhidas.filter(c => ehDaEmpresa(c, emp));

      // Movimentos (uma chamada por conta: a API filtra uma conta por vez) e sangrias,
      // p/ abrir a transferência do turno sangria por sangria, por empresa em paralelo.
      // Sangrias com +1 dia: o caixa que vira a meia-noite tem sangria datada no dia
      // seguinte. Falha nas sangrias → fica o total do turno.
      let atual = 0;
      const movsPorEmpresa = await Promise.all(alvo.map(async (emp) => {
        const filtros = { dataInicial, dataFinal, empresaCodigo: emp.empresa_codigo };
        const contasEmp = contasDaEmpresa(emp);
        if (!contasEmp.length) { atual++; return []; } // empresa sem conta caixa escolhida: nem consulta
        const [porConta, sangrias] = await Promise.all([
          Promise.all(contasEmp.map(conta => qualityApi.buscarMovimentoConta(chave.chave, { ...filtros, contaCodigo: conta })
            .then(lista => (lista || []).filter(mv => Number(mv.contaCodigo) === conta)) // garante: a API vaza fora do filtro às vezes
            .catch(() => []))),
          qualityApi.buscarSangriasCaixa(chave.chave, { ...filtros, dataFinal: somarDias(dataFinal, 1) })
            .catch(e => { console.warn('[caixa adm] sangrias', e); return []; }),
        ]);
        const m = porConta.flat();
        atual++;
        setLoadingProgress({ atual, total: alvo.length, mensagem: `${emp.nome}: ${m.length} movimentos` });
        const movs = m.map((mv, ordem) => ({
          ...mv,
          _ordem: ordem, // ordem original da API (desempate dentro do mesmo dia)
          _empresaId: emp.id,
          _empresaNome: labelEmpresa(emp),
          _empresaCnpj: emp.cnpj,
          empresaCodigo: Number(emp.empresa_codigo),
        }));
        return detalharSangrias(movs, sangrias || [], nomesFuncionarios);
      }));

      setMovimentos(movsPorEmpresa.flat());
      setPlanoContas(plano || []);
      setContas(ctas || []);
      setClientesQuality(cliQ || []);
      setFornecedoresQuality(forn || []);
      setContasClassificadas(classif || []);
      setSelecao({ bloco: null, chaves: [] });
      // Falha nas conciliações não derruba o extrato: avisa e segue sem elas.
      await recarregarConciliacoes(classif).catch(e => {
        setConciliacoes([]);
        setError('Movimentos carregados, mas as conciliações não: ' + e.message);
      });
      setCarregado(true);
    } catch (err) {
      setError('Erro ao carregar movimentos: ' + err.message);
    } finally {
      setLoadingDados(false);
    }
  }, [redeSel, redeId, empresaSel, empresasDaRede, dataInicial, dataFinal, contasSel, labelEmpresa, recarregarConciliacoes, chavesApi, ehCliente]);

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

  // Opções do filtro de contas: contas caixa da rede, só as da empresa escolhida
  // (quando a Quality informa a empresa da conta).
  const opcoesContas = useMemo(() => {
    const codEmpresa = empresaSel ? Number(empresasDaRede.find(e => e.id === empresaSel)?.empresa_codigo) : null;
    const nomeEmpresa = new Map(empresasDaRede.map(e => [Number(e.empresa_codigo), labelEmpresa(e)]));
    return Array.from(contasCaixa.values()).map(c => {
      const q = mapaContas.get(Number(c.conta_codigo));
      const empresaCodigo = q?.empresaCodigo != null ? Number(q.empresaCodigo) : null;
      return {
        codigo: Number(c.conta_codigo),
        nome: q?.descricao || c.descricao || `Caixa #${c.conta_codigo}`,
        empresaCodigo,
        empresaNome: empresaCodigo != null ? nomeEmpresa.get(empresaCodigo) || '' : '',
      };
    })
      .filter(o => codEmpresa == null || o.empresaCodigo == null || o.empresaCodigo === codEmpresa)
      .sort((a, b) => (a.empresaNome || '').localeCompare(b.empresaNome || '') || a.nome.localeCompare(b.nome));
  }, [contasCaixa, mapaContas, empresaSel, empresasDaRede, labelEmpresa]);

  // Seleção valendo: só o que ainda existe nas opções (trocar de empresa não deixa lixo); vazio = todas.
  const contasFiltro = useMemo(() => {
    const disponiveis = new Set(opcoesContas.map(o => o.codigo));
    return new Set(contasSel.filter(c => disponiveis.has(c)));
  }, [contasSel, opcoesContas]);

  // Um bloco por (empresa, conta caixa): saldo anterior + lançamentos em ordem
  // de data com saldo composto (saldo anterior + entradas − saídas, linha a linha).
  //   saldo final    = saldo da API no ÚLTIMO movimento do período (confiável)
  //   saldo anterior = saldo final − (entradas − saídas)
  // Sem saldo da API em nenhum movimento da conta → saldo anterior 0 (sinalizado).
  const contasComMovimento = useMemo(() => {
    const blocos = new Map();
    movimentos.forEach(m => {
      if (!contasCaixa.has(Number(m.contaCodigo))) return;
      if (contasFiltro.size && !contasFiltro.has(Number(m.contaCodigo))) return;
      const k = `${m._empresaId}|${Number(m.contaCodigo)}`;
      let b = blocos.get(k);
      if (!b) {
        const conta = mapaContas.get(m.contaCodigo);
        b = {
          chave: k,
          empresaId: m._empresaId,
          empresaNome: m._empresaNome,
          empresaCodigo: Number(m.empresaCodigo),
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
        const sg = m._sangria;
        return {
          id: `${m._empresaId}-${m.movimentoContaCodigo ?? m.codigo ?? m._ordem}${sg ? `-s${sg.codigo}` : ''}`,
          empresaId: m._empresaId,
          empresaNome: m._empresaNome,
          empresaCnpj: m._empresaCnpj,
          data: String(m.dataMovimento || '').slice(0, 10),
          // sangria aberta: some o "TRANSF." — a linha é a sangria, não a transferência
          descricao: (sg ? (m.descricao || '').trim().replace(/^TRANSF\.?\s*/i, '') : (m.descricao || '').trim()) || '—',
          documento: m.documento || m.numeroDocumento || '',
          tipo: isCredito ? 'credito' : 'debito',
          valor: Math.abs(Number(m.valor || 0)),
          planoCodigo: m.planoContaGerencialCodigo,
          planoNome: plano?.planoContaGerencialNome || plano?.nome || plano?.descricao || '—',
          contaCodigo: b.contaCodigo,
          contaNome: b.contaNome,
          pessoaTipo: sg ? 'Funcionário' : pessoa.tipo,
          pessoaRazao: sg ? sg.funcionarioNome : pessoa.razao,
          pessoaCnpj: sg ? '' : sanitizarCnpj(pessoa.cnpj),
          saldoApi: m._semSaldoApi ? null : saldoDepoisApi(m),
          sangria: sg || null,
          sangriasNaoConferem: m._sangriasNaoConferem || null,
          // Chave estável p/ conciliação (o lançamento vem da API, não do banco)
          movimentoContaCodigo: m.movimentoContaCodigo ?? m.codigo ?? null,
          chaveItem: (m.movimentoContaCodigo ?? m.codigo) != null
            ? `m:${m.movimentoContaCodigo ?? m.codigo}${sg ? `:s:${sg.codigo}` : ''}` : null,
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
      const saldoAnterior = saldoFinalApi != null ? Math.round((saldoFinalApi - (entradas - saidas)) * 100) / 100 || 0 : 0;
      let corrente = saldoAnterior;
      const linhas = lancs.map(l => {
        // em centavos: somas de float deixavam "-R$ 0,00" quando o caixa zera
        corrente = Math.round((corrente + (l.tipo === 'credito' ? l.valor : -l.valor)) * 100) / 100 || 0;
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
  }, [movimentos, contasCaixa, contasFiltro, mapaContas, mapaPlanoContas, mapaClientesQ, mapaFornecedores]);

  const variasEmpresas = new Set(contasComMovimento.map(b => b.empresaId)).size > 1;

  // Relatório "Conciliações por depósito": um quadro por (empresa, conta caixa), com as
  // conciliações cujo depósito (saída) cai no período, no dia do depósito. Respeita os
  // filtros de empresa e de contas. Usa só o que está gravado na conciliação.
  const relatorioConciliacoes = useMemo(() => {
    const codEmpresa = empresaSel ? Number(empresasDaRede.find(e => e.id === empresaSel)?.empresa_codigo) : null;
    const nomeEmpresa = new Map(empresasDaRede.map(e => [Number(e.empresa_codigo), labelEmpresa(e)]));
    const porConta = new Map();
    conciliacoes.forEach(c => {
      const conta = Number(c.conta_codigo), emp = Number(c.empresa_codigo);
      if (!contasCaixa.has(conta)) return;
      if (contasFiltro.size && !contasFiltro.has(conta)) return;
      if (codEmpresa != null && emp !== codEmpresa) return;
      const k = `${emp}|${conta}`;
      if (!porConta.has(k)) {
        const q = mapaContas.get(conta);
        porConta.set(k, {
          chave: k, empresaCodigo: emp, empresaNome: nomeEmpresa.get(emp) || `Empresa ${emp}`,
          contaNome: q?.descricao || q?.nome || contasCaixa.get(conta)?.descricao || `Caixa #${conta}`, lista: [],
        });
      }
      porConta.get(k).lista.push(c);
    });
    return [...porConta.values()].map(b => {
      const dias = agruparConciliacoesPorDeposito(b.lista, { de: dataInicial, ate: dataFinal });
      const tot = dias.reduce((t, d) => ({ entradas: t.entradas + d.totalEntradas, saidas: t.saidas + d.totalSaidas, n: t.n + d.grupos.length }), { entradas: 0, saidas: 0, n: 0 });
      return { ...b, dias, totalEntradas: Math.round(tot.entradas * 100) / 100, totalSaidas: Math.round(tot.saidas * 100) / 100, qtd: tot.n };
    }).filter(b => b.qtd > 0)
      .sort((a, b) => a.empresaNome.localeCompare(b.empresaNome) || a.contaNome.localeCompare(b.contaNome));
  }, [conciliacoes, contasCaixa, contasFiltro, empresaSel, empresasDaRede, labelEmpresa, mapaContas, dataInicial, dataFinal]);
  const variasEmpresasRel = new Set(relatorioConciliacoes.map(b => b.empresaCodigo)).size > 1;

  // item_chave -> conciliação (com todos os itens dela)
  const conciliacaoPorItem = useMemo(() => {
    const m = new Map();
    conciliacoes.forEach(c => (c.itens || []).forEach(i => m.set(i.item_chave, c)));
    return m;
  }, [conciliacoes]);

  // Conciliação da linha, nas duas granularidades: a sangria pode ter sido conciliada
  // sozinha ou dentro do turno (chave do movimento); a linha do turno, inteira ou
  // sangria a sangria — aí todas precisam estar conciliadas (parcial = não conciliada).
  const conciliacaoDaLinha = useCallback((l) => {
    if (!l?.chaveItem) return null;
    const direta = conciliacaoPorItem.get(l.chaveItem);
    if (direta) return direta;
    if (l.sangria && l.movimentoContaCodigo != null) return conciliacaoPorItem.get(chaveTurno(l.movimentoContaCodigo)) || null;
    return null;
  }, [conciliacaoPorItem]);
  // Linha do turno com só parte das sangrias conciliadas: { feitas, total } (senão null).
  const turnoParcial = useCallback((l) => {
    if (!l?.turno) return null;
    const feitas = l.turno.sangrias.filter(sg => conciliacaoPorItem.has(sg.chaveItem)).length;
    return feitas ? { feitas, total: l.turno.sangrias.length } : null;
  }, [conciliacaoPorItem]);
  const concLinha = useCallback((l) => {
    const c = conciliacaoDaLinha(l);
    if (c || !l?.turno) return c;
    const p = turnoParcial(l);
    // turno todo conciliado sangria a sangria: mostra a conciliação da 1ª (pode haver mais de uma)
    return p && p.feitas === p.total ? conciliacaoPorItem.get(l.turno.sangrias[0].chaveItem) : null;
  }, [conciliacaoDaLinha, turnoParcial, conciliacaoPorItem]);

  // Blocos do Extrato na visão escolhida (por sangria ou agrupado por turno).
  const blocosExtrato = useMemo(() => (modoSangria !== 'turno' ? contasComMovimento : contasComMovimento.map(b => {
    const dias = b.dias.map(d => ({ ...d, linhas: agruparLinhasPorTurno(d.linhas) }));
    return { ...b, dias, linhas: dias.flatMap(d => d.linhas) };
  })), [contasComMovimento, modoSangria]);

  // O que aparece na tabela (a seleção e os totais do cabeçalho seguem nos blocos inteiros)
  const blocosVisiveis = useMemo(
    () => (soPendentes ? blocosExtrato.map(b => filtrarNaoConciliados(b, l => !!concLinha(l))) : blocosExtrato),
    [blocosExtrato, soPendentes, concLinha],
  );

  // Totais por bloco: entradas já conciliadas × pendentes (do período na tela).
  const resumoConciliacao = useMemo(() => {
    const r = new Map();
    contasComMovimento.forEach(b => {
      let conc = 0, pend = 0;
      b.linhas.forEach(l => {
        if (l.tipo !== 'credito') return;
        if (conciliacaoDaLinha(l)) conc += l.valor; else pend += l.valor;
      });
      r.set(b.chave, { conc, pend });
    });
    return r;
  }, [contasComMovimento, conciliacaoDaLinha]);

  // Linhas marcadas (só do bloco da seleção) e o "saldo conciliado" = entradas − saídas marcadas.
  const blocoSel = blocosExtrato.find(b => b.chave === selecao.bloco) || null;
  const linhasSel = useMemo(() => {
    if (!blocoSel) return [];
    const chaves = new Set(selecao.chaves);
    return blocoSel.linhas.filter(l => chaves.has(l.chaveItem));
  }, [blocoSel, selecao.chaves]);
  const selEntradas = linhasSel.filter(l => l.tipo === 'credito');
  const selSaidas = linhasSel.filter(l => l.tipo === 'debito');
  const totSelEntradas = selEntradas.reduce((s, l) => s + l.valor, 0);
  const totSelSaidas = selSaidas.reduce((s, l) => s + l.valor, 0);
  const saldoSel = Math.round((totSelEntradas - totSelSaidas) * 100) / 100;

  const alternarSelecao = (bloco, l) => {
    if (!l.chaveItem || concLinha(l) || turnoParcial(l)) return;
    setSelecao(s => {
      const base = s.bloco === bloco ? s.chaves : []; // marcar em outra conta recomeça a seleção
      const chaves = base.includes(l.chaveItem) ? base.filter(c => c !== l.chaveItem) : [...base, l.chaveItem];
      return { bloco: chaves.length ? bloco : null, chaves };
    });
  };
  const limparSelecao = () => setSelecao({ bloco: null, chaves: [] });

  const conciliarSelecionados = async () => {
    if (!blocoSel || !selEntradas.length || !selSaidas.length) return;
    setConciliando(true);
    setError(null);
    try {
      await conciliacaoService.conciliar({
        chaveApiId: redeId,
        empresaCodigo: blocoSel.empresaCodigo,
        contaCodigo: blocoSel.contaCodigo,
        criadoPorNome: (ehCliente ? getClienteSession() : getAdminSession())?.usuario?.nome || null,
        itens: linhasSel.map(l => ({
          item_chave: l.chaveItem,
          lado: l.tipo === 'credito' ? 'entrada' : 'saida',
          movimento_conta_codigo: l.movimentoContaCodigo,
          sangria_codigo: l.sangria?.codigo ?? null,
          data: l.data,
          valor: l.valor,
          descricao: l.sangria
            ? `${l.descricao} · ${[l.sangria.hora, l.sangria.funcionarioNome].filter(Boolean).join(' · ')}`
            : l.turno
              ? `${l.descricao} · ${l.turno.sangrias.length} sangria${l.turno.sangrias.length !== 1 ? 's' : ''}`
              : l.descricao,
        })),
      });
      limparSelecao();
      await recarregarConciliacoes(contasClassificadas);
    } catch (err) {
      setError('Erro ao conciliar: ' + err.message);
    } finally {
      setConciliando(false);
    }
  };

  const desfazerConciliacao = async (conciliacaoId) => {
    await conciliacaoService.desfazer(conciliacaoId);
    await recarregarConciliacoes(contasClassificadas);
  };

  if (loading) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-blue-500" /></div>;
  }

  const lblFiltro = 'block text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1';
  const inpFiltro = 'w-full h-10 rounded-lg border border-gray-200 bg-white px-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-gray-50 disabled:text-gray-400';

  return (
    <div>
      <PageHeader title="Caixa Administrativo" description="Movimento do período nas contas caixa, por conta, com saldo anterior e saldo composto" />

      {/* Filtros: rede, empresa (opcional), contas caixa e período, FIXOS onde nascem.
          O sticky começa colado no header (top-16) e "puxa" o padding do <main> para
          dentro dele (-mt/pt casam com p-4/sm:p-6/lg:p-8), então a barra não sobe nada
          ao rolar; a faixa de cima tem a cor do fundo da página e cobre o que passa por
          baixo entre o header e a barra. O vidro fica numa camada de FUNDO (absolute):
          ele tem overflow hidden, e por cima cortaria os menus da rede e das contas. */}
      <div className="sticky top-16 z-20 mb-4 -mt-4 pt-4 sm:-mt-6 sm:pt-6 lg:-mt-6 lg:pt-6">
        {/* mesma cor do fundo de cada portal (.app-bg / .app-bg-cliente no index.css) */}
        <div aria-hidden="true" className={`absolute inset-x-0 top-0 h-4 sm:h-6 lg:h-8 dark:bg-[#0b1220] ${ehCliente ? 'bg-[#f1f5f9]' : 'bg-[#f8fafc]'}`} />
        <div className="relative">
        <VidroLiquido raio={16} className="vidro-barra" aria-hidden="true" style={{ position: 'absolute', inset: 0 }} />
        <div className="relative z-[1] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr_150px_150px_auto] gap-3 items-end">
          <div>
            <label className={lblFiltro}>Rede</label>
            {ehCliente ? (
              // fixa (a do login): sem cara de campo editável
              <div className="flex h-10 items-center gap-2 rounded-lg bg-gray-100 px-3 text-sm font-medium text-gray-800 dark:bg-white/[0.06] dark:text-gray-100">
                <Building2 className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                <span className="truncate">{redeSel?.nome || 'Rede'}</span>
              </div>
            ) : (
              <SeletorRedeBPO
                chavesApi={chavesApi}
                redesAutosystem={redesAutosystem}
                contagensPorRede={contagensPorRede}
                value={redeSel}
                onChange={setRedeSel}
              />
            )}
          </div>
          <div>
            <label className={lblFiltro}>Empresa <span className="normal-case font-normal text-gray-400">(opcional)</span></label>
            <select value={empresaSel} onChange={e => setEmpresaSel(e.target.value)} disabled={!redeSel} className={inpFiltro}>
              <option value="">Todas as empresas</option>
              {empresasDaRede.map(e => <option key={e.id} value={e.id}>{labelEmpresa(e)}</option>)}
            </select>
          </div>
          <div>
            <label className={lblFiltro}>Contas caixa</label>
            <SeletorContasCaixa opcoes={opcoesContas} selecionadas={contasFiltro} onChange={setContasSel}
              desabilitado={!redeId} carregando={carregandoContas} mostrarEmpresa={!empresaSel && empresasDaRede.length > 1} />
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
        <div className="bg-white rounded-2xl border border-amber-200/60 dark:border-amber-500/30 px-6 py-16 text-center shadow-sm">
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
        <>
        {/* Visões em abas; o modo das sangrias fica na mesma linha, à direita */}
        <AbasPagina rotulo="Visão" ativa={visao} onTrocar={setVisao}
          abas={[{ id: 'extrato', rotulo: 'Extrato', Icon: Wallet },
            { id: 'conciliacoes', rotulo: 'Conciliações por depósito', Icon: Layers }]}
          direita={(
            <div className="inline-flex flex-wrap items-center gap-x-4 gap-y-2">
              {visao === 'extrato' && (
                <Segmentado rotulo="Mostrar" valor={soPendentes ? 'pendentes' : 'todos'} onChange={k => setSoPendentes(k === 'pendentes')}
                  opcoes={[{ k: 'todos', label: 'Todos' },
                    { k: 'pendentes', label: 'Não conciliados', dica: 'Só as entradas e saídas que ainda faltam conciliar' }]} />
              )}
              <Segmentado rotulo="Sangrias" valor={modoSangria} onChange={k => { setModoSangria(k); limparSelecao(); }}
                opcoes={[{ k: 'sangria', label: 'Por sangria', dica: 'Uma linha por sangria; ao conciliar, cada sangria entra separada' },
                  { k: 'turno', label: 'Agrupadas por turno', dica: 'Uma linha por turno; ao conciliar, o turno entra inteiro' }]} />
            </div>
          )}>
          {visao === 'conciliacoes' ? (
            <RelatorioConciliacoes blocos={relatorioConciliacoes} mostrarEmpresa={variasEmpresasRel} de={dataInicial} ate={dataFinal} modoEntradas={modoSangria} />
          ) : (
          <div className="space-y-5">
            {blocosVisiveis.map(b => (
              // Card com altura da janela (abaixo da barra de filtros fixa; 15rem = header + padding
              // + barra + margens, p/ a página não rolar com uma conta só): fica parado e só as
              // linhas rolam por dentro; cabeçalho das colunas e "Total do período" ficam presos.
              <div key={b.chave} className="bg-white rounded-2xl border border-gray-200/60 shadow-sm overflow-hidden flex flex-col max-h-[calc(100dvh-15rem)]">
                <div className="shrink-0 px-5 py-3 border-b border-gray-100 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Wallet className="h-4 w-4 text-blue-500" />
                  <h3 className="text-sm font-semibold text-gray-800">{b.contaNome}</h3>
                  {variasEmpresas && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-gray-500">
                      <Building2 className="h-3 w-3" /> {b.empresaNome}
                    </span>
                  )}
                  <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                    {resumoConciliacao.get(b.chave)?.conc > 0 && (
                      <span className="inline-flex items-center gap-1 text-emerald-700" title="Entradas do período já conciliadas com saídas">
                        <CheckCircle2 className="h-3 w-3" /> Entradas conciliadas {formatCurrency(resumoConciliacao.get(b.chave).conc)}
                      </span>
                    )}
                    {resumoConciliacao.get(b.chave)?.pend > 0 && (
                      <span className="text-amber-600" title="Entradas do período ainda sem saída conciliada">
                        A conciliar {formatCurrency(resumoConciliacao.get(b.chave).pend)}
                      </span>
                    )}
                    <span className="text-gray-400">{b.linhas.length} {soPendentes ? (b.linhas.length !== 1 ? 'não conciliados' : 'não conciliado') : `lançamento${b.linhas.length !== 1 ? 's' : ''}`}</span>
                  </span>
                </div>
                {soPendentes && b.linhas.length === 0 ? (
                  <p className="flex items-center justify-center gap-2 px-5 py-10 text-sm text-gray-600">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" /> Tudo conciliado nesta conta no período.
                  </p>
                ) : (
                <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-gray-50 border-b border-gray-100 text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                        <th className="text-left px-5 py-2.5 w-[110px]">Data</th>
                        <th className="text-center px-2 py-2.5 w-[90px]" title="Marque entradas e saídas e clique em Conciliar valores">Conciliado</th>
                        <th className="text-left px-3 py-2.5">Histórico</th>
                        <th className="text-left px-3 py-2.5">Conta</th>
                        <th className="text-right px-3 py-2.5 w-[140px]">Entrada</th>
                        <th className="text-right px-3 py-2.5 w-[140px]">Saída</th>
                        <th className="text-right px-5 py-2.5 w-[150px]" title={soPendentes ? 'Saldo real da conta depois do lançamento (inclui os conciliados, que estão ocultos)' : undefined}>Saldo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {!soPendentes && <tr className="bg-blue-50/30">
                        <td className="px-5 py-2 text-[12px] text-gray-500 font-mono">{formatDataBR(dataInicial)}</td>
                        <td className="px-3 py-2 text-[12px] font-semibold text-gray-700" colSpan={5}>
                          Saldo anterior
                          {b.semSaldoApi && <span className="ml-2 font-normal text-amber-600" title="A API não informou o saldo desta conta no período; o saldo composto parte de zero.">(sem saldo informado pela API — considerado 0)</span>}
                        </td>
                        <td className={`px-5 py-2 text-right font-mono tabular-nums text-[12.5px] font-semibold ${b.saldoAnterior < 0 ? 'text-red-600' : 'text-gray-800'}`}>{formatCurrency(b.saldoAnterior)}</td>
                      </tr>}
                      {b.dias.map(d => (
                        <React.Fragment key={d.data}>
                          <tr className="bg-gray-50 border-t border-gray-200">
                            <td className="px-5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-600" colSpan={7}>
                              <span className="inline-flex items-center gap-1.5"><Calendar className="h-3 w-3 text-gray-400" />{formatDataBR(d.data)} · {DIAS_SEMANA_NOME[new Date(`${d.data}T00:00:00`).getDay()] || ''}</span>
                            </td>
                          </tr>
                          {d.linhas.map(l => {
                            const conc = concLinha(l);
                            const parcial = conc ? null : turnoParcial(l);
                            const marcada = selecao.bloco === b.chave && selecao.chaves.includes(l.chaveItem);
                            const destacada = !!conc && conc.id === destaque;
                            // Linha conciliada: o clique destaca (ou tira o destaque) da conciliação
                            // inteira em amarelo; o modal abre pelo ✓ ou pelo ícone de relatório da saída.
                            // Linha comum: o clique abre o modal, como antes.
                            return (
                            <tr key={l.id}
                              onClick={() => (conc ? setDestaque(d => (d === conc.id ? null : conc.id)) : setDetalheMov(l))}
                              title={conc ? (destacada ? 'Clique para tirar o destaque' : 'Clique para destacar a conciliação') : undefined}
                              className={`cursor-pointer ${destacada
                                ? 'bg-[rgba(253,230,138,0.55)] hover:bg-[rgba(253,230,138,0.75)] dark:bg-[rgba(245,158,11,0.2)] dark:hover:bg-[rgba(245,158,11,0.28)] shadow-[inset_3px_0_0_#f59e0b]'
                                : marcada ? 'bg-blue-50/70 hover:bg-blue-50' : 'hover:bg-gray-50/70'}`}>
                              <td className="px-5 py-2 text-[12px] text-gray-600 font-mono whitespace-nowrap">{formatDataBR(l.data)}</td>
                              <td className="px-2 py-2 text-center" onClick={e => e.stopPropagation()}>
                                {conc ? (
                                  <button type="button" onClick={() => { setDestaque(conc.id); setDetalheMov(l); }}
                                    title={`Conciliado${conc.criado_por_nome ? ` por ${conc.criado_por_nome}` : ''} em ${new Date(conc.criado_em).toLocaleDateString('pt-BR')} — clique para ver`}
                                    className="inline-flex h-6 w-6 items-center justify-center rounded-full text-emerald-600 hover:bg-emerald-50">
                                    <CheckCircle2 className="h-4 w-4" />
                                  </button>
                                ) : parcial ? (
                                  <span title={`${parcial.feitas} de ${parcial.total} sangrias deste turno já conciliadas — veja por sangria`}
                                    className="inline-flex items-center rounded-full bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700">
                                    {parcial.feitas}/{parcial.total}
                                  </span>
                                ) : l.chaveItem ? (
                                  <input type="checkbox" checked={marcada} onChange={() => alternarSelecao(b.chave, l)}
                                    aria-label={`Marcar ${l.tipo === 'credito' ? 'entrada' : 'saída'} de ${formatCurrency(l.valor)} para conciliar`}
                                    className="h-4 w-4 cursor-pointer rounded border-gray-300 accent-blue-600" />
                                ) : null}
                              </td>
                              <td className="px-3 py-2 text-[12.5px] text-gray-800">
                                <span className="line-clamp-2">{l.descricao}</span>
                                {l.sangria && (
                                  <span className="block text-[11px] text-gray-500">
                                    Sangria {l.sangria.indice}/{l.sangria.total}
                                    {l.sangria.hora && <> · {l.sangria.data && l.sangria.data !== l.data ? `${formatDataBR(l.sangria.data).slice(0, 5)} ` : ''}{l.sangria.hora}</>}
                                    {l.sangria.funcionarioNome && <> · {l.sangria.funcionarioNome}</>}
                                    {l.sangria.coo && <> · COO {l.sangria.coo}</>}
                                    {l.sangria.observacao && <> · Obs.: {l.sangria.observacao}</>}
                                  </span>
                                )}
                                {l.turno && (
                                  <span className="block text-[11px] text-gray-500">
                                    Turno · {l.turno.sangrias.length} sangria{l.turno.sangrias.length !== 1 ? 's' : ''}
                                    {(() => { const nomes = [...new Set(l.turno.sangrias.map(x => x.sangria?.funcionarioNome).filter(Boolean))]; return nomes.length ? <> · {nomes.join(', ')}</> : null; })()}
                                  </span>
                                )}
                                {l.sangriasNaoConferem && (
                                  <span className="block text-[11px] text-amber-600" title="As sangrias do caixa não somam o valor transferido; por isso a linha mostra o total do turno.">
                                    Sangrias do caixa somam {formatCurrency(l.sangriasNaoConferem.soma)} ({l.sangriasNaoConferem.qtd}) — mostrando o total
                                  </span>
                                )}
                                {l.documento && <span className="text-[10.5px] text-gray-400 font-mono">Doc. {l.documento}</span>}
                              </td>
                              <td className="px-3 py-2 text-[12px] text-gray-600">{l.planoNome}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-[12.5px] text-emerald-700">{l.tipo === 'credito' ? formatCurrency(l.valor) : ''}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-[12.5px] text-red-600 whitespace-nowrap">
                                {l.tipo === 'debito' && (
                                  <span className="inline-flex items-center justify-end gap-1.5 font-mono tabular-nums">
                                    {conc && (
                                      <button type="button" onClick={e => { e.stopPropagation(); setDestaque(conc.id); setDetalheMov(l); }}
                                        title="Ver as entradas desta saída" aria-label={`Ver as entradas conciliadas com a saída de ${formatCurrency(l.valor)}`}
                                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-amber-600 hover:bg-amber-100 dark:text-amber-400 dark:hover:bg-amber-500/20">
                                        <FileText className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    {formatCurrency(l.valor)}
                                  </span>
                                )}
                              </td>
                              <td className={`px-5 py-2 text-right font-mono tabular-nums text-[12.5px] ${l.saldo < 0 ? 'text-red-600' : 'text-gray-800'}`}>{formatCurrency(l.saldo)}</td>
                            </tr>
                            );
                          })}
                          {/* bg-blue-50/40 não tem conversão no tema escuro do index.css: dark explícito */}
                          <tr className="bg-blue-50/40 dark:bg-[rgba(47,135,127,0.16)] dark:border-y dark:border-white/5 text-[12px] font-semibold">
                            <td className="px-5 py-2 text-gray-700" colSpan={4}>{soPendentes ? 'Não conciliado em' : 'Total do dia'} {formatDataBR(d.data)}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">{d.entradas ? formatCurrency(d.entradas) : '—'}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-red-600">{d.saidas ? formatCurrency(d.saidas) : '—'}</td>
                            <td className={`px-5 py-2 text-right font-mono tabular-nums ${d.saldo < 0 ? 'text-red-600' : 'text-gray-900'}`} title="Saldo no fim do dia">{soPendentes ? '' : formatCurrency(d.saldo)}</td>
                          </tr>
                        </React.Fragment>
                      ))}
                    </tbody>
                    <tfoot className="sticky bottom-0 z-10">
                      <tr className="border-t border-gray-200 bg-gray-50 text-[12.5px] font-semibold shadow-[0_-1px_0_rgba(0,0,0,0.06)]">
                        <td className="px-5 py-2.5 text-gray-700" colSpan={4}>{soPendentes ? 'Total não conciliado' : 'Total do período'}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">{formatCurrency(b.entradas)}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-red-600">{formatCurrency(b.saidas)}</td>
                        <td className={`px-5 py-2.5 text-right font-mono tabular-nums ${b.saldoFinal < 0 ? 'text-red-600' : 'text-gray-900'}`}>{soPendentes ? '' : formatCurrency(b.saldoFinal)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                )}
              </div>
            ))}
          </div>
          )}
        </AbasPagina>
        </>
      )}

      {/* Barra de conciliação: aparece com algo marcado. "Saldo conciliado" = entradas − saídas marcadas. */}
      {linhasSel.length > 0 && (
        <div data-barra-inferior className="fixed bottom-5 left-1/2 z-30 w-[min(860px,calc(100%-2rem))] -translate-x-1/2">
          <VidroLiquido raio={18} className="vidro-entra">
            <div className="relative z-[2] flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider vidro-texto-2">Conciliação · {blocoSel?.contaNome}</p>
                <p className="text-[12px] vidro-texto-2">
                  {selEntradas.length} entrada{selEntradas.length !== 1 ? 's' : ''} · {selSaidas.length} saída{selSaidas.length !== 1 ? 's' : ''}
                  {(!selEntradas.length || !selSaidas.length) && <span className="text-amber-600"> — marque ao menos uma de cada</span>}
                </p>
              </div>
              <div className="flex items-center gap-5 font-mono tabular-nums text-[13px]">
                <span><span className="block text-[10px] font-sans uppercase tracking-wider vidro-texto-2">Entradas</span><span className="text-emerald-700 dark:text-emerald-400">{formatCurrency(totSelEntradas)}</span></span>
                <span><span className="block text-[10px] font-sans uppercase tracking-wider vidro-texto-2">Saídas</span><span className="text-red-600 dark:text-red-400">{formatCurrency(totSelSaidas)}</span></span>
                <span title="Entradas marcadas − saídas marcadas">
                  <span className="block text-[10px] font-sans uppercase tracking-wider vidro-texto-2">Saldo conciliado</span>
                  <span className={`font-semibold ${saldoSel === 0 ? '' : 'text-amber-600'}`}>{formatCurrency(saldoSel)}</span>
                </span>
              </div>
              <div className="ml-auto flex items-center gap-2">
                <button type="button" onClick={limparSelecao}
                  className="vidro-fechar inline-flex h-9 items-center gap-1 rounded-lg px-3 text-[13px]">
                  <X className="h-4 w-4" /> Limpar
                </button>
                <button type="button" onClick={conciliarSelecionados}
                  disabled={conciliando || !selEntradas.length || !selSaidas.length}
                  title={saldoSel !== 0 ? 'Entradas e saídas marcadas não batem; a diferença fica registrada na conciliação' : undefined}
                  className="vidro-acao inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[13px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed">
                  {conciliando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
                  Conciliar valores
                </button>
              </div>
            </div>
          </VidroLiquido>
        </div>
      )}

      <ModalDetalheMovimento mov={detalheMov} onClose={() => setDetalheMov(null)}
        conciliacao={concLinha(detalheMov)}
        podeDesfazer={(c) => !ehCliente || c?.criado_por_tipo === 'cliente'}
        onDesfazer={async (id) => { await desfazerConciliacao(id); setDetalheMov(null); }} />
    </div>
  );
}

// Escolha entre poucas opções, na linha das abas
function Segmentado({ rotulo, valor, onChange, opcoes }) {
  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{rotulo}</span>
      <div role="radiogroup" aria-label={rotulo} className="inline-flex gap-1 rounded-lg bg-gray-100 p-0.5">
        {opcoes.map(({ k, label, dica }) => (
          <button key={k} type="button" role="radio" aria-checked={valor === k} title={dica}
            onClick={() => { if (valor !== k) onChange(k); }}
            className={`rounded-md px-3 py-1 text-[12px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
              valor === k ? 'bg-white font-semibold text-gray-900 shadow-sm ring-1 ring-black/5' : 'font-medium text-gray-500 hover:text-gray-800'}`}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

// Relatório "Conciliações por depósito": por conta caixa e por dia do depósito, cada
// depósito (saída) com as entradas que serviram de base para ele logo abaixo.
// Só leitura; desfazer continua no detalhe do lançamento (aba Extrato).
// modoEntradas: 'sangria' = uma linha por sangria; 'turno' = sangrias do mesmo turno somadas.
function RelatorioConciliacoes({ blocos, mostrarEmpresa, de, ate, modoEntradas }) {
  if (!blocos.length) {
    return (
      <div className="bg-white rounded-2xl border border-gray-200/60 px-6 py-16 text-center shadow-sm">
        <Layers className="h-8 w-8 text-gray-300 mx-auto mb-2" />
        <p className="text-sm font-semibold text-gray-800 mb-1">Nenhum depósito conciliado no período</p>
        <p className="text-xs text-gray-500">Concilie entradas com a saída na aba Extrato. O depósito aparece aqui no dia dele, de {formatDataBR(de)} a {formatDataBR(ate)}.</p>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {blocos.map(b => {
        const diferencaTotal = Math.round((b.totalEntradas - b.totalSaidas) * 100) / 100;
        return (
          <div key={b.chave} className="bg-white rounded-2xl border border-gray-200/60 shadow-sm overflow-hidden flex flex-col max-h-[calc(100dvh-15rem)]">
            <div className="shrink-0 px-5 py-3 border-b border-gray-100 flex flex-wrap items-center gap-x-3 gap-y-1">
              <Layers className="h-4 w-4 text-blue-500" />
              <h3 className="text-sm font-semibold text-gray-800">{b.contaNome}</h3>
              {mostrarEmpresa && <span className="inline-flex items-center gap-1 text-[11px] text-gray-500"><Building2 className="h-3 w-3" /> {b.empresaNome}</span>}
              <span className="ml-auto text-[11px] text-gray-400">{b.qtd} depósito{b.qtd !== 1 ? 's' : ''} conciliado{b.qtd !== 1 ? 's' : ''}</span>
            </div>
            <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-gray-50 border-b border-gray-100 text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                    <th className="text-left px-5 py-2.5 w-[110px]">Data</th>
                    <th className="text-left px-3 py-2.5">Histórico</th>
                    <th className="text-right px-3 py-2.5 w-[150px]">Entradas</th>
                    <th className="text-right px-5 py-2.5 w-[150px]">Depósito</th>
                  </tr>
                </thead>
                <tbody>
                  {b.dias.map(d => (
                    <React.Fragment key={d.data}>
                      <tr className="bg-gray-50 border-t border-gray-200">
                        <td className="px-5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-600" colSpan={4}>
                          <span className="inline-flex items-center gap-1.5"><Calendar className="h-3 w-3 text-gray-400" />{formatDataBR(d.data)} · {DIAS_SEMANA_NOME[new Date(`${d.data}T00:00:00`).getDay()] || ''}</span>
                        </td>
                      </tr>
                      {d.grupos.map(g => (
                        <React.Fragment key={g.id}>
                          {/* Depósito(s) da conciliação */}
                          {g.saidas.map(sd => (
                            <tr key={sd.item_chave} className="bg-[rgba(253,230,138,0.35)] dark:bg-[rgba(245,158,11,0.14)] shadow-[inset_3px_0_0_#f59e0b] border-t border-amber-200/60 dark:border-amber-500/20">
                              <td className="px-5 py-2 text-[12px] text-gray-700 font-mono whitespace-nowrap">{formatDataBR(sd.data)}</td>
                              <td className="px-3 py-2 text-[12.5px] font-semibold text-gray-900">
                                <span className="inline-flex items-start gap-1.5"><ArrowUpFromLine className="h-3.5 w-3.5 mt-0.5 shrink-0 text-red-500" /><span className="line-clamp-2">{sd.descricao || 'Depósito'}</span></span>
                                <span className="block pl-5 text-[10.5px] font-normal text-gray-500">
                                  {g.entradas.length} entrada{g.entradas.length !== 1 ? 's' : ''}
                                  {modoEntradas === 'turno' && (() => { const n = agruparEntradasPorTurno(g.entradas).filter(t => t.turno).length; return n ? ` em ${n} turno${n !== 1 ? 's' : ''}` : ''; })()} · conciliado{g.conciliacao.criado_por_nome ? ` por ${g.conciliacao.criado_por_nome}` : ''} em {new Date(g.conciliacao.criado_em).toLocaleDateString('pt-BR')}
                                  {g.conciliacao.observacao && <> · Obs.: {g.conciliacao.observacao}</>}
                                </span>
                              </td>
                              <td />
                              <td className="px-5 py-2 text-right font-mono tabular-nums text-[12.5px] font-semibold text-red-600 whitespace-nowrap">{formatCurrency(Number(sd.valor))}</td>
                            </tr>
                          ))}
                          {/* Entradas que serviram de base para o depósito */}
                          {modoEntradas === 'turno' ? agruparEntradasPorTurno(g.entradas).map(t => (
                            <tr key={t.chave} className="border-t border-gray-50">
                              <td className="px-5 py-1.5 text-[11.5px] text-gray-500 font-mono whitespace-nowrap pl-9">{formatDataBR(t.data)}</td>
                              <td className="px-3 py-1.5 text-[12px] text-gray-700">
                                <span className="block border-l-2 border-gray-200 pl-3">
                                  <span className="line-clamp-2">{t.descricao || '—'}</span>
                                  {t.turno && <span className="block text-[10.5px] text-gray-500">{t.qtd} sangria{t.qtd !== 1 ? 's' : ''}</span>}
                                </span>
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums text-[12px] text-emerald-700 whitespace-nowrap">{formatCurrency(t.valor)}</td>
                              <td />
                            </tr>
                          )) : g.entradas.map(en => (
                            <tr key={en.item_chave} className="border-t border-gray-50">
                              <td className="px-5 py-1.5 text-[11.5px] text-gray-500 font-mono whitespace-nowrap pl-9">{formatDataBR(en.data)}</td>
                              <td className="px-3 py-1.5 text-[12px] text-gray-700"><span className="line-clamp-2 border-l-2 border-gray-200 pl-3">{en.descricao || '—'}</span></td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums text-[12px] text-emerald-700 whitespace-nowrap">{formatCurrency(Number(en.valor))}</td>
                              <td />
                            </tr>
                          ))}
                          <tr className="border-t border-gray-100 text-[11.5px]">
                            <td />
                            <td className="px-3 py-1.5 text-gray-500">
                              Soma das entradas
                              {g.diferenca !== 0 && <span className="ml-2 font-semibold text-amber-600">diferença {formatCurrency(g.diferenca)}</span>}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">{formatCurrency(g.totalEntradas)}</td>
                            <td className="px-5 py-1.5 text-right font-mono tabular-nums font-semibold text-red-600 whitespace-nowrap">{formatCurrency(g.totalSaidas)}</td>
                          </tr>
                        </React.Fragment>
                      ))}
                      <tr className="bg-blue-50/40 dark:bg-[rgba(47,135,127,0.16)] dark:border-y dark:border-white/5 text-[12px] font-semibold">
                        <td className="px-5 py-2 text-gray-700" colSpan={2}>Total do dia {formatDataBR(d.data)} · {d.grupos.length} depósito{d.grupos.length !== 1 ? 's' : ''}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">{formatCurrency(d.totalEntradas)}</td>
                        <td className="px-5 py-2 text-right font-mono tabular-nums text-red-600">{formatCurrency(d.totalSaidas)}</td>
                      </tr>
                    </React.Fragment>
                  ))}
                </tbody>
                <tfoot className="sticky bottom-0 z-10">
                  <tr className="border-t border-gray-200 bg-gray-50 text-[12.5px] font-semibold shadow-[0_-1px_0_rgba(0,0,0,0.06)]">
                    <td className="px-5 py-2.5 text-gray-700" colSpan={2}>
                      Total do período
                      {diferencaTotal !== 0 && <span className="ml-2 text-[11.5px] text-amber-600">diferença {formatCurrency(diferencaTotal)}</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">{formatCurrency(b.totalEntradas)}</td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums text-red-600">{formatCurrency(b.totalSaidas)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Conciliação do lançamento aberto no modal. Numa SAÍDA mostra as entradas que a
// compõem (o pedido principal); numa ENTRADA, a(s) saída(s) a que ela foi ligada.
// Os itens são os gravados na conciliação (data/valor/descrição do momento), então
// aparecem mesmo os de fora do período na tela.
function BlocoConciliacao({ conciliacao, itemAtual, isCredito, onDesfazer, podeDesfazer = true }) {
  const [confirmando, setConfirmando] = useState(false);
  const [desfazendo, setDesfazendo] = useState(false);
  const [erro, setErro] = useState(null);
  const itens = [...(conciliacao.itens || [])].sort((a, b) => String(a.data).localeCompare(String(b.data)) || String(a.item_chave).localeCompare(String(b.item_chave)));
  const entradas = itens.filter(i => i.lado === 'entrada');
  const saidas = itens.filter(i => i.lado === 'saida');
  const principais = isCredito ? saidas : entradas; // o "outro lado" do lançamento aberto
  const outrosMesmoLado = (isCredito ? entradas : saidas).filter(i => i.item_chave !== itemAtual);
  const totEnt = Number(conciliacao.total_entradas || 0);
  const totSai = Number(conciliacao.total_saidas || 0);
  const diferenca = Math.round((totEnt - totSai) * 100) / 100;

  const desfazer = async () => {
    setDesfazendo(true); setErro(null);
    try { await onDesfazer(conciliacao.id); } catch (e) { setErro(e.message); setDesfazendo(false); }
  };

  const lista = (titulo, itensLista, cor) => (
    <div>
      <p className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-500">{titulo}</p>
      <ul className="divide-y divide-gray-100">
        {itensLista.map(i => (
          <li key={i.id} className={`flex items-start gap-3 px-3 py-1.5 text-[12.5px] ${i.item_chave === itemAtual ? 'bg-blue-50/60' : ''}`}>
            <span className="font-mono text-[11.5px] text-gray-500 whitespace-nowrap pt-px">{formatDataBR(i.data)}</span>
            <span className="flex-1 min-w-0 text-gray-800 line-clamp-2">{i.descricao || '—'}</span>
            <span className={`font-mono tabular-nums whitespace-nowrap ${cor}`}>{formatCurrency(Number(i.valor))}</span>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50/30">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-emerald-100">
        <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0" />
        <p className="text-[12.5px] font-semibold text-gray-800 flex-1">
          {isCredito ? 'Conciliada com' : `Entradas desta saída (${entradas.length})`}
        </p>
        <span className="text-[10.5px] text-gray-500">
          {conciliacao.criado_por_nome ? `${conciliacao.criado_por_nome} · ` : ''}{new Date(conciliacao.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
        </span>
      </div>
      {lista(isCredito ? 'Saídas' : 'Entradas', principais, isCredito ? 'text-red-600' : 'text-emerald-700')}
      {outrosMesmoLado.length > 0 && (
        lista(isCredito ? 'Outras entradas da mesma conciliação' : 'Outras saídas da mesma conciliação',
          outrosMesmoLado, isCredito ? 'text-emerald-700' : 'text-red-600')
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-emerald-100 px-3 py-2 text-[12px] font-mono tabular-nums">
        <span>Entradas <span className="text-emerald-700">{formatCurrency(totEnt)}</span></span>
        <span>Saídas <span className="text-red-600">{formatCurrency(totSai)}</span></span>
        <span>Diferença <span className={diferenca ? 'text-amber-600 font-semibold' : 'text-gray-700'}>{formatCurrency(diferenca)}</span></span>
        <span className="ml-auto font-sans">
          {!podeDesfazer ? (
            <span className="text-[11.5px] text-gray-500">Conciliada pela CCI — só a CCI pode desfazer</span>
          ) : !confirmando ? (
            <button type="button" onClick={() => setConfirmando(true)} className="text-[12px] text-red-600 hover:underline">Desfazer conciliação</button>
          ) : (
            <span className="inline-flex items-center gap-2 text-[12px]">
              <span className="text-gray-600">Desfazer para todos os {itens.length} lançamentos?</span>
              <button type="button" onClick={desfazer} disabled={desfazendo}
                className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2 py-1 font-semibold text-white hover:bg-red-700 disabled:opacity-60">
                {desfazendo && <Loader2 className="h-3 w-3 animate-spin" />} Desfazer
              </button>
              <button type="button" onClick={() => setConfirmando(false)} disabled={desfazendo} className="text-gray-500 hover:underline">Cancelar</button>
            </span>
          )}
        </span>
      </div>
      {erro && <p className="px-3 pb-2 text-[11.5px] text-red-600">Erro ao desfazer: {erro}</p>}
    </div>
  );
}

function ModalDetalheMovimento({ mov, onClose, conciliacao, onDesfazer, podeDesfazer = () => true }) {
  if (!mov) return null;
  const isCredito = mov.tipo === 'credito';
  return (
    <Modal open={!!mov} onClose={onClose} title="Detalhes do movimento" size={conciliacao ? 'lg' : 'md'}>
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

        {conciliacao && (
          <BlocoConciliacao conciliacao={conciliacao} itemAtual={mov.chaveItem} isCredito={isCredito} onDesfazer={onDesfazer} podeDesfazer={podeDesfazer(conciliacao)} />
        )}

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
          {mov.sangria && (
            <>
              <DetalheLinha label="Sangria" valor={`${mov.sangria.indice} de ${mov.sangria.total}${mov.sangria.alterada ? ' · alterada' : ''}`}
                hint={mov.sangria.codigo != null ? `#${mov.sangria.codigo}` : null} />
              <DetalheLinha label="Data/hora" valor={`${formatDataBR(mov.sangria.data)} ${mov.sangria.hora || ''}`.trim()} mono />
              {mov.sangria.coo && <DetalheLinha label="COO" valor={mov.sangria.coo} mono />}
              {mov.sangria.observacao && <DetalheLinha label="Observação" valor={mov.sangria.observacao} />}
              <DetalheLinha label="Transferência do turno" valor={formatCurrency(mov.sangria.valorTransferencia)} mono
                hint={`caixa #${mov.sangria.caixaCodigo}`} />
            </>
          )}
          {mov.saldoAnterior != null && (
            <DetalheLinha label="Saldo anterior" valor={formatCurrency(Number(mov.saldoAnterior))} mono />
          )}
        </div>
      </div>
    </Modal>
  );
}

// Multisseleção das contas caixa. Nada marcado = todas.
function SeletorContasCaixa({ opcoes, selecionadas, onChange, desabilitado, carregando, mostrarEmpresa }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (e) => { if (ref.current && !ref.current.contains(e.target)) setAberto(false); };
    const esc = (e) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);

  const alternar = (codigo) => {
    const novo = new Set(selecionadas);
    if (novo.has(codigo)) novo.delete(codigo); else novo.add(codigo);
    // marcar todas = mesmo que "todas" (fica vazio, e conta nova cadastrada já entra)
    onChange(novo.size === opcoes.length ? [] : [...novo]);
  };

  const resumo = carregando ? 'Carregando contas...'
    : !opcoes.length ? (desabilitado ? 'Selecione a rede' : 'Nenhuma conta caixa')
      : !selecionadas.size ? 'Todas as contas caixa'
        : selecionadas.size === 1 ? (opcoes.find(o => selecionadas.has(o.codigo))?.nome || '1 conta')
          : `${selecionadas.size} de ${opcoes.length} contas`;

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setAberto(a => !a)} disabled={desabilitado || carregando || !opcoes.length}
        aria-haspopup="listbox" aria-expanded={aberto}
        className="w-full h-10 rounded-lg border border-gray-200 bg-white px-3 text-sm flex items-center gap-2 text-left focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-gray-50 disabled:text-gray-400">
        {carregando ? <Loader2 className="h-4 w-4 animate-spin text-gray-400 flex-shrink-0" /> : <Wallet className="h-4 w-4 text-gray-400 flex-shrink-0" />}
        <span className={`flex-1 truncate ${selecionadas.size ? 'text-gray-900' : 'text-gray-600'}`}>{resumo}</span>
        <ChevronDown className={`h-4 w-4 text-gray-400 flex-shrink-0 transition-transform ${aberto ? 'rotate-180' : ''}`} />
      </button>
      {aberto && (
        <div role="listbox" aria-multiselectable="true"
          className="absolute left-0 right-0 top-full mt-1 z-40 min-w-[260px] bg-white rounded-xl border border-gray-200/70 shadow-xl overflow-hidden">
          <button type="button" onClick={() => onChange([])}
            className="w-full flex items-center gap-2 px-3 py-2 text-left text-[13px] border-b border-gray-100 hover:bg-gray-50">
            <Marcador marcado={!selecionadas.size} />
            <span className="font-medium text-gray-800">Todas as contas caixa</span>
          </button>
          <div className="max-h-64 overflow-y-auto py-1">
            {opcoes.map(o => (
              <button key={o.codigo} type="button" role="option" aria-selected={selecionadas.has(o.codigo)} onClick={() => alternar(o.codigo)}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-gray-50">
                <Marcador marcado={selecionadas.has(o.codigo)} />
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-gray-800">{o.nome}</span>
                  {mostrarEmpresa && o.empresaNome && <span className="block truncate text-[11px] text-gray-500">{o.empresaNome}</span>}
                </span>
                <span className="text-[10.5px] text-gray-400 font-mono">#{o.codigo}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Marcador({ marcado }) {
  return (
    <span className={`h-4 w-4 rounded border flex items-center justify-center flex-shrink-0 ${marcado ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300 bg-white'}`}>
      {marcado && <Check className="h-3 w-3" />}
    </span>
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
