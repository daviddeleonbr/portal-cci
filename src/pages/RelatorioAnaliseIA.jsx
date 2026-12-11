import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Sparkles, Loader2, AlertCircle, Building2, Network, Zap, Key,
  RefreshCw, Wand2, Info, ShoppingCart, FileBarChart, Wallet, GitBranch, Lock, Printer, Scale,
} from 'lucide-react';
import * as controllerIA from '../services/analiseControllerService';
import RelatorioController from '../components/ia/RelatorioController';
import RelatorioControllerImpresso from '../components/ia/RelatorioControllerImpresso';
import * as clientesService from '../services/clientesService';
import * as mapService from '../services/mapeamentoService';
import * as mascaraDreService from '../services/mascaraDreService';
import * as mascaraFluxoService from '../services/mascaraFluxoCaixaService';
import * as vendasIA from '../services/vendasInsightsService';
import * as dreIA from '../services/dreInsightsService';
import * as fluxoIA from '../services/fluxoInsightsService';
import * as geralIA from '../services/diagnosticoGeralService';
import * as dreAutoIA from '../services/dreInsightsAutosystemService';
import * as fluxoAutoIA from '../services/fluxoInsightsAutosystemService';
import * as vendasAutoIA from '../services/vendasInsightsAutosystemService';
import * as autosystemService from '../services/autosystemService';
import { carregarApiKey, salvarApiKey, limparApiKey, carregarConfiguracaoIa } from '../services/iaSharedHelpers';
import { montarEscopo, carregarRelatorios, salvarResultadoIa, salvarNota, salvarNotasItens } from '../services/analiseIaRelatorioService';
import { useAnonimizador } from '../services/anonimizarService';
import { useAdminSession } from '../hooks/useAuth';
import AnaliseIaView from '../components/ia/AnaliseIaView';
import RelatorioDissertativo from '../components/ia/RelatorioDissertativo';
import { NotasItensProvider } from '../components/ia/notasItens';
import Modal from '../components/ui/Modal';
import AbasPagina from '../components/ui/AbasPagina';
import FiltrosFlutuantes from '../components/ui/FiltrosFlutuantes';

const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

// Multiseleção: só as empresas escolhidas (vazio = todas)
function soDoFiltro(empresas, filtro) {
  if (!filtro) return empresas;
  const ids = new Set(filtro.split(','));
  return empresas.filter(e => ids.has(e.id));
}
// "Rede X · 2 de 5 empresas" quando nem todas estão na análise (vai para o relatório)
function nomeComFiltro(nome, escolhidas, todas) {
  if (escolhidas.length >= todas.length) return nome;
  return escolhidas.length === 1
    ? `${nome} · ${escolhidas[0].nome || escolhidas[0].razao_social || 'Empresa'}`
    : `${nome} · ${escolhidas.length} de ${todas.length} empresas`;
}

export default function RelatorioAnaliseIA({ modoRede = false, origem = 'webposto' } = {}) {
  const { clienteId, chaveApiId, asRedeId } = useParams();
  const isAutosystem = origem === 'autosystem';
  const navigate = useNavigate();
  const { labelEmpresa, labelRede, labelCnpj } = useAnonimizador();
  const session = useAdminSession();
  const podeUsarIA = (session?.usuario?.permissoes || []).includes('analise_ia');

  // Contexto (cliente OU rede virtual)
  const [loading, setLoading] = useState(true);
  // contextoBase = rede/empresa inteira; `contexto` (abaixo) = filtrado pela categoria.
  // ?empresas=id1,id2 (rede): só essas empresas — multiseleção em Consultoria
  const [searchParams] = useSearchParams();
  const filtroEmpresas = searchParams.get('empresas') || '';
  const [contextoBase, setContexto] = useState(null); // { tipo, cliente?, rede?, empresaCodigos?, chaveApi }
  // Categoria de empresa (só rede): '' = geral (todas as empresas).
  const [categoriaIA, setCategoriaIA] = useState('');
  const [err, setErr] = useState(null);

  const hoje = new Date();
  const [mesRef, setMesRef] = useState({ ano: hoje.getFullYear(), mes: hoje.getMonth() + 1 });
  const [tab, setTab] = useState('vendas');

  // Mascaras (para DRE e Fluxo)
  const [mascarasDre, setMascarasDre] = useState([]);
  const [mascaraDreId, setMascaraDreId] = useState('');
  const [mascarasFluxo, setMascarasFluxo] = useState([]);
  const [mascaraFluxoId, setMascaraFluxoId] = useState('');

  // Resultados por aba: { vendas, dre, fluxo, geral } → { insights, usage, dados, mesKey }
  const [resultados, setResultados] = useState({ vendas: null, dre: null, fluxo: null, geral: null, controller: null });
  const [loadingAba, setLoadingAba] = useState(null);
  const [progress, setProgress] = useState('');
  // Notas explicativas do consultor (por aba) — persistidas no banco e impressas no PDF.
  const [notas, setNotas] = useState({ vendas: '', dre: '', fluxo: '', geral: '' });
  const [notaStatus, setNotaStatus] = useState('idle'); // idle | saving | saved | error
  // Notas por item: { [aba]: { [chaveItem]: texto } }
  const [notasItens, setNotasItens] = useState({ vendas: {}, dre: {}, fluxo: {}, geral: {} });

  // API key — inicializa do localStorage (sync) e hidrata do Supabase
  // (chave admin-managed em `configuracoes_ia`) ao montar. Assim qualquer
  // admin que abrir a página já tem a chave configurada pela CCI.
  const [apiKey, setApiKey] = useState(() => carregarApiKey());
  const [modalKey, setModalKey] = useState(false);
  const [tempKey, setTempKey] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const cfg = await carregarConfiguracaoIa();
        if (cfg?.apiKey && cfg.apiKey !== apiKey) setApiKey(cfg.apiKey);
      } catch { /* mantém o que veio do localStorage */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mesKey = `${mesRef.ano}-${String(mesRef.mes).padStart(2, '0')}`;

  // ─── Load contexto + mascaras ────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        setLoading(true); setErr(null);
        // Escopo para carregar SÓ as máscaras liberadas pra esta rede/cliente
        // (igual ao RelatorioDRE). Sem isso, a IA pegava a máscara padrão global
        // — que pode não ter os mapeamentos de vendas desta rede.
        let escopoMascara = { asRedeId: null, chaveApiId: null };
        if (isAutosystem) {
          escopoMascara = { asRedeId, chaveApiId: null };
          // Empresas da rede = clientes com as_rede_id (mesma fonte do RelatorioDREAsRede),
          // não a query viva do ERP.
          const [rede, todosClientes] = await Promise.all([
            autosystemService.buscarRede(asRedeId),
            clientesService.listarClientes(),
          ]);
          if (!rede) throw new Error('Rede Autosystem não encontrada');
          const todasAs = (todosClientes || []).filter(c =>
            c.as_rede_id === asRedeId && c.status === 'ativo' && c.empresa_codigo != null);
          const empresas = soDoFiltro(todasAs, filtroEmpresas);
          if (empresas.length === 0) throw new Error('Nenhuma empresa Autosystem ativa encontrada nesta rede');
          const empresaCodigos = empresas.map(e => Number(e.empresa_codigo));
          setContexto({
            tipo: 'rede-as',
            rede: { ...rede, nome: nomeComFiltro(rede.nome, empresas, todasAs) },
            empresas,
            empresaCodigos,
            cliente: { nome: nomeComFiltro(rede.nome, empresas, todasAs), _empresaCodigos: empresaCodigos },
          });
        } else if (modoRede) {
          escopoMascara = { asRedeId: null, chaveApiId };
          const [chaves, clientes] = await Promise.all([
            mapService.listarChavesApi(),
            clientesService.listarClientes(),
          ]);
          const chave = chaves.find(c => c.id === chaveApiId);
          if (!chave) throw new Error('Rede não encontrada');
          const todasWp = (clientes || []).filter(c => c.chave_api_id === chaveApiId
            && c.usa_webposto && c.empresa_codigo && c.status !== 'inativo');
          const empresas = soDoFiltro(todasWp, filtroEmpresas);
          if (empresas.length === 0) throw new Error('Nenhuma empresa Webposto ativa encontrada nesta rede');
          setContexto({
            tipo: 'rede',
            rede: { ...chave, nome: nomeComFiltro(chave.nome, empresas, todasWp) },
            chaveApi: chave.chave,
            empresas,
            cliente: {
              nome: nomeComFiltro(chave.nome, empresas, todasWp),
              _empresas: empresas,
              _empresaCodigos: empresas.map(e => Number(e.empresa_codigo)),
            },
          });
        } else {
          const cli = await clientesService.buscarCliente(clienteId);
          if (!cli?.chave_api_id) throw new Error('Cliente sem chave API');
          escopoMascara = { asRedeId: cli.as_rede_id || null, chaveApiId: cli.chave_api_id || null };
          const chaves = await mapService.listarChavesApi();
          const chave = chaves.find(c => c.id === cli.chave_api_id);
          if (!chave) throw new Error('Chave API não encontrada');
          setContexto({ tipo: 'empresa', cliente: cli, chaveApi: chave.chave, rede: chave });
        }
        // Mascaras
        const [mds, mfs] = await Promise.all([
          mascaraDreService.listarMascaras(escopoMascara).catch(() => []),
          mascaraFluxoService.listarMascaras(escopoMascara).catch(() => []),
        ]);
        setMascarasDre(mds || []);
        setMascarasFluxo(mfs || []);
        if (mds?.length && !mascaraDreId) setMascaraDreId((mds.find(m => m.padrao) || mds[0]).id);
        if (mfs?.length && !mascaraFluxoId) setMascaraFluxoId((mfs.find(m => m.padrao) || mfs[0]).id);
      } catch (e) { setErr(e.message || String(e)); }
      finally { setLoading(false); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteId, chaveApiId, modoRede, filtroEmpresas]);

  // Quando troca mes, limpa a tela na hora (a carga do cache abaixo repopula).
  useEffect(() => {
    setResultados({ vendas: null, dre: null, fluxo: null, geral: null, controller: null });
    setNotas({ vendas: '', dre: '', fluxo: '', geral: '', controller: '' });
    setNotasItens({ vendas: {}, dre: {}, fluxo: {}, geral: {}, controller: {} });
    setNotaStatus('idle');
  }, [mesKey]);

  // ─── Categoria de empresa (só rede) ─────────────────────────────
  // Categorias presentes entre as empresas da rede (monta o seletor).
  const categoriasPresentes = useMemo(() => {
    const emps = contextoBase?.tipo !== 'empresa' ? (contextoBase?.empresas || []) : [];
    return clientesService.CATEGORIAS_EMPRESA_AUTOSYSTEM
      .map(cat => ({ ...cat, qtd: emps.filter(e => e.categoria_empresa === cat.key).length }))
      .filter(cat => cat.qtd > 0);
  }, [contextoBase]);
  const rotuloCategoriaIA = categoriaIA ? clientesService.rotuloCategoriaEmpresa(categoriaIA) : null;

  // Contexto efetivo: com categoria, a rede vira só as empresas daquela categoria
  // (todas as análises — vendas/DRE/fluxo/geral — leem empresas daqui). O nome
  // ganha o sufixo da categoria, que vai pro payload e pro relatório.
  const contexto = useMemo(() => {
    if (!contextoBase || !categoriaIA || contextoBase.tipo === 'empresa') return contextoBase;
    const empresas = (contextoBase.empresas || []).filter(e => e.categoria_empresa === categoriaIA);
    const empresaCodigos = empresas.map(e => Number(e.empresa_codigo));
    const sufixo = ` · ${rotuloCategoriaIA}`;
    return {
      ...contextoBase,
      empresas,
      empresaCodigos,
      rede: contextoBase.rede ? { ...contextoBase.rede, nome: `${contextoBase.rede.nome || ''}${sufixo}` } : contextoBase.rede,
      cliente: {
        ...contextoBase.cliente,
        nome: `${contextoBase.cliente?.nome || ''}${sufixo}`,
        _empresas: empresas,
        _empresaCodigos: empresaCodigos,
      },
    };
  }, [contextoBase, categoriaIA, rotuloCategoriaIA]);

  // Trocar a categoria limpa a tela na hora (o cache da categoria repopula).
  useEffect(() => {
    setResultados({ vendas: null, dre: null, fluxo: null, geral: null, controller: null });
    setNotas({ vendas: '', dre: '', fluxo: '', geral: '', controller: '' });
    setNotasItens({ vendas: {}, dre: {}, fluxo: {}, geral: {}, controller: {} });
    setNotaStatus('idle');
  }, [categoriaIA]);

  // ─── Escopo estavel (empresa | rede | rede-as) p/ cache + notas ──
  // Com categoria, o escopo ganha o sufixo `|cat:<categoria>`: cada categoria
  // tem a sua análise salva e as suas notas, separadas da análise geral.
  const escopoCtx = useMemo(() => {
    if (!contexto) return null;
    const tipo = contexto.tipo;
    let cliId = null, chvId = null, asId = null;
    if (tipo === 'empresa') {
      cliId = contexto.cliente?.id || clienteId || null;
      chvId = contexto.cliente?.chave_api_id || null;
      asId = contexto.cliente?.as_rede_id || null;
    } else if (tipo === 'rede') {
      chvId = chaveApiId || null;
    } else if (tipo === 'rede-as') {
      asId = asRedeId || null;
    }
    const base = montarEscopo({ tipo, clienteId: cliId, chaveApiId: chvId, asRedeId: asId });
    let escopo = base && categoriaIA && tipo !== 'empresa' ? `${base}|cat:${categoriaIA}` : base;
    if (escopo && filtroEmpresas && tipo !== 'empresa') escopo = `${escopo}|emp:${filtroEmpresas.split(',').sort().join(',')}`;
    return escopo ? { escopo, tipo, clienteId: cliId, chaveApiId: chvId, asRedeId: asId } : null;
  }, [contexto, clienteId, chaveApiId, asRedeId, categoriaIA, filtroEmpresas]);

  // ─── Carrega o cache (resultado da IA + nota) do periodo ─────────
  // Evita regenerar (economiza tokens) e traz de volta as notas ja escritas.
  useEffect(() => {
    if (!escopoCtx?.escopo) return;
    let cancelado = false;
    (async () => {
      try {
        const mapa = await carregarRelatorios({ escopo: escopoCtx.escopo, ano: mesRef.ano, mes: mesRef.mes });
        if (cancelado) return;
        const novoRes = { vendas: null, dre: null, fluxo: null, geral: null, controller: null };
        const novasNotas = { vendas: '', dre: '', fluxo: '', geral: '', controller: '' };
        const novasNotasItens = { vendas: {}, dre: {}, fluxo: {}, geral: {}, controller: {} };
        ['vendas', 'dre', 'fluxo', 'geral', 'controller'].forEach(aba => {
          const row = mapa[aba];
          if (!row) return;
          novasNotas[aba] = row.nota || '';
          novasNotasItens[aba] = row.notas_itens || {};
          if (row.insights) {
            novoRes[aba] = {
              insights: row.insights, usage: row.usage, dados: row.dados,
              mesKey, geradoEm: row.gerado_em, doCache: true,
            };
          }
        });
        setResultados(novoRes);
        setNotas(novasNotas);
        setNotasItens(novasNotasItens);
      } catch (e) {
        console.warn('[analise-ia] falha ao carregar cache:', e.message || e);
      }
    })();
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [escopoCtx, mesKey]);

  // Persiste o resultado da IA (best-effort — nao quebra o fluxo se falhar).
  const persistirResultado = useCallback((aba, r, dados) => {
    if (!escopoCtx?.escopo) return;
    salvarResultadoIa({
      escopo: escopoCtx.escopo, aba, ano: mesRef.ano, mes: mesRef.mes,
      chaveApiId: escopoCtx.chaveApiId, asRedeId: escopoCtx.asRedeId, clienteId: escopoCtx.clienteId,
      insights: r.insights, dados, usage: r.usage,
    }).catch(e => console.warn('[analise-ia] falha ao salvar cache:', e.message || e));
  }, [escopoCtx, mesRef]);

  const onNotaChange = useCallback((aba, texto) => {
    setNotas(prev => ({ ...prev, [aba]: texto }));
    setNotaStatus('idle');
  }, []);

  const salvarNotaAba = useCallback(async (aba) => {
    if (!escopoCtx?.escopo) return;
    setNotaStatus('saving');
    try {
      await salvarNota({
        escopo: escopoCtx.escopo, aba, ano: mesRef.ano, mes: mesRef.mes,
        chaveApiId: escopoCtx.chaveApiId, asRedeId: escopoCtx.asRedeId, clienteId: escopoCtx.clienteId,
        texto: notas[aba] || '',
      });
      setNotaStatus('saved');
    } catch (e) {
      console.warn('[analise-ia] falha ao salvar nota:', e.message || e);
      setNotaStatus('error');
    }
  }, [escopoCtx, mesRef, notas]);

  // Nota por item/tópico: atualiza o mapa da aba (removendo chave vazia) e persiste.
  const salvarNotaItem = useCallback((aba, chave, texto, rotulo) => {
    setNotasItens(prev => {
      const mapaAba = { ...(prev[aba] || {}) };
      if (texto && texto.trim()) mapaAba[chave] = { rotulo: rotulo || '', texto: texto.trim() };
      else delete mapaAba[chave];
      const proximo = { ...prev, [aba]: mapaAba };
      if (escopoCtx?.escopo) {
        salvarNotasItens({
          escopo: escopoCtx.escopo, aba, ano: mesRef.ano, mes: mesRef.mes,
          chaveApiId: escopoCtx.chaveApiId, asRedeId: escopoCtx.asRedeId, clienteId: escopoCtx.clienteId,
          notasItens: mapaAba,
        }).catch(e => console.warn('[analise-ia] falha ao salvar nota de item:', e.message || e));
      }
      return proximo;
    });
  }, [escopoCtx, mesRef]);

  const navegarMes = (delta) => {
    let a = mesRef.ano, m = mesRef.mes + delta;
    while (m < 1) { m += 12; a--; }
    while (m > 12) { m -= 12; a++; }
    setMesRef({ ano: a, mes: m });
  };

  // ─── Geracao ────────────────────────────────────────────────
  const garantirApiKey = () => {
    if (apiKey) return true;
    setTempKey(''); setModalKey(true);
    return false;
  };

  const gerarVendas = useCallback(async () => {
    if (!contexto || !garantirApiKey()) return;
    setLoadingAba('vendas'); setErr(null);
    try {
      const dados = isAutosystem
        ? await vendasAutoIA.prepararDadosVendasAutosystem({
            rede: contexto.rede,
            empresaCodigos: contexto.empresaCodigos,
            empresas: contexto.empresas,
            mesRef,
            onProgress: setProgress,
          })
        : await vendasIA.prepararDadosVendas({
            cliente: contexto.cliente,
            modoRede,
            chaveApi: contexto.chaveApi,
            mesRef,
            onProgress: setProgress,
          });
      setProgress('Processando análise...');
      const r = isAutosystem
        ? await vendasAutoIA.gerarAnaliseVendasAutosystemIA(dados, apiKey, { modoRede })
        : await vendasIA.gerarAnaliseVendasIA(dados, apiKey, { modoRede });
      setResultados(prev => ({ ...prev, vendas: { insights: r.insights, usage: r.usage, dados, mesKey } }));
      persistirResultado('vendas', r, dados);
    } catch (e) { setErr(e.message || String(e)); }
    finally { setLoadingAba(null); setProgress(''); }
  }, [contexto, apiKey, mesRef, modoRede, mesKey, persistirResultado]);

  const gerarDRE = useCallback(async () => {
    if (!contexto || !garantirApiKey()) return;
    if (!mascaraDreId) { setErr('Selecione uma máscara DRE'); return; }
    setLoadingAba('dre'); setErr(null);
    try {
      const chaveApiIdForMap = modoRede ? chaveApiId : contexto.cliente.chave_api_id;
      const dados = isAutosystem
        ? await dreAutoIA.agregarDadosDREAutosystem({
            rede: contexto.rede,
            empresaCodigos: contexto.empresaCodigos,
            empresas: contexto.empresas,
            mascaraId: mascaraDreId,
            mesRef,
            onProgress: setProgress,
          })
        : await dreIA.agregarDadosDRE({
            cliente: contexto.cliente,
            modoRede,
            chaveApi: contexto.chaveApi,
            chaveApiId: chaveApiIdForMap,
            mascaraId: mascaraDreId,
            mesRef,
            onProgress: setProgress,
          });
      setProgress('Processando análise...');
      const r = await dreIA.gerarAnaliseDREIA(dados, apiKey);
      setResultados(prev => ({ ...prev, dre: { insights: r.insights, usage: r.usage, dados, mesKey } }));
      persistirResultado('dre', r, dados);
    } catch (e) { setErr(e.message || String(e)); }
    finally { setLoadingAba(null); setProgress(''); }
  }, [contexto, apiKey, mesRef, modoRede, mesKey, mascaraDreId, chaveApiId, persistirResultado]);

  const gerarFluxo = useCallback(async () => {
    if (!contexto || !garantirApiKey()) return;
    if (!mascaraFluxoId) { setErr('Selecione uma máscara de Fluxo'); return; }
    setLoadingAba('fluxo'); setErr(null);
    try {
      const chaveApiIdForContas = modoRede ? chaveApiId : contexto.cliente.chave_api_id;
      const dados = isAutosystem
        ? await fluxoAutoIA.agregarDadosFluxoAutosystem({
            rede: contexto.rede,
            empresaCodigos: contexto.empresaCodigos,
            mascaraFluxoId,
            mesRef,
            onProgress: setProgress,
          })
        : await fluxoIA.agregarDadosFluxo({
            cliente: contexto.cliente,
            modoRede,
            chaveApi: contexto.chaveApi,
            chaveApiId: chaveApiIdForContas,
            mascaraFluxoId,
            mesRef,
            onProgress: setProgress,
          });
      setProgress('Processando análise...');
      const r = await fluxoIA.gerarAnaliseFluxoIA(dados, apiKey);
      setResultados(prev => ({ ...prev, fluxo: { insights: r.insights, usage: r.usage, dados, mesKey } }));
      persistirResultado('fluxo', r, dados);
    } catch (e) { setErr(e.message || String(e)); }
    finally { setLoadingAba(null); setProgress(''); }
  }, [contexto, apiKey, mesRef, modoRede, mesKey, mascaraFluxoId, chaveApiId, persistirResultado]);

  // Controller: investiga as causas da variação do caixa (fluxo + DRE + transferências
  // entre empresas + capital de giro + combustíveis). Reaproveita a DRE e as Vendas já
  // geradas no mês; sem DRE gerada, busca os dados da DRE (sem custo de IA).
  const gerarController = useCallback(async () => {
    if (!contexto || !garantirApiKey()) return;
    if (!mascaraFluxoId) { setErr('Selecione uma máscara de Fluxo'); return; }
    setLoadingAba('controller'); setErr(null);
    try {
      const dreDoMes = resultados.dre?.mesKey === mesKey && (!resultados.dre.dados?.mascara_dre?.id || resultados.dre.dados.mascara_dre.id === mascaraDreId)
        ? resultados.dre.dados : null;
      let dadosDre = dreDoMes;
      if (!dadosDre && mascaraDreId) {
        setProgress('Buscando a DRE do período...');
        dadosDre = isAutosystem
          ? await dreAutoIA.agregarDadosDREAutosystem({ rede: contexto.rede, empresaCodigos: contexto.empresaCodigos, empresas: contexto.empresas, mascaraId: mascaraDreId, mesRef, onProgress: setProgress })
          : await dreIA.agregarDadosDRE({ cliente: contexto.cliente, modoRede, chaveApi: contexto.chaveApi,
            chaveApiId: modoRede ? chaveApiId : contexto.cliente.chave_api_id, mascaraId: mascaraDreId, mesRef, onProgress: setProgress });
      }
      const dadosVendas = resultados.vendas?.mesKey === mesKey ? resultados.vendas.dados : null;
      const pacote = await controllerIA.montarPacote({
        contexto, isAutosystem, modoRede, chaveApiId, mascaraFluxoId, mesRef, dadosDre, dadosVendas, onProgress: setProgress,
      });
      setProgress('A IA está investigando as causas...');
      const r = await controllerIA.gerarAnaliseController(pacote);
      setResultados(prev => ({ ...prev, controller: { insights: r.insights, usage: r.usage, dados: pacote, mesKey } }));
      persistirResultado('controller', r, pacote);
    } catch (e) { setErr(e.message || String(e)); }
    finally { setLoadingAba(null); setProgress(''); }
  }, [contexto, mesRef, modoRede, mesKey, mascaraFluxoId, mascaraDreId, chaveApiId, resultados.dre, resultados.vendas, persistirResultado]);

  // Fase 5: investigar uma conta / pergunta do proprietário. A resposta entra no
  // resultado do controller (insights.investigacoes / insights.perguntas) e é salva.
  const [ocupadoController, setOcupadoController] = useState(null);
  const atualizarController = useCallback((alterar, usage) => {
    setResultados(prev => {
      const atual = prev.controller;
      if (!atual) return prev;
      const insights = alterar(atual.insights || {});
      persistirResultado('controller', { insights, usage: usage || atual.usage }, atual.dados);
      return { ...prev, controller: { ...atual, insights } };
    });
  }, [persistirResultado]);
  const investigarContaController = useCallback(async (conta) => {
    const res = resultados.controller;
    if (!res) return;
    setOcupadoController(`conta:${conta}`); setErr(null);
    try {
      const inv = await controllerIA.investigarConta(res.dados, res.insights, conta);
      atualizarController(ins => ({ ...ins, investigacoes: { ...(ins.investigacoes || {}), [conta]: inv } }));
    } catch (e) { setErr(e.message || String(e)); }
    finally { setOcupadoController(null); }
  }, [resultados.controller, atualizarController]);
  const perguntarAoController = useCallback(async (pergunta) => {
    const res = resultados.controller;
    if (!res) return;
    setOcupadoController('pergunta'); setErr(null);
    try {
      const p = await controllerIA.perguntarController(res.dados, res.insights, pergunta);
      atualizarController(ins => ({ ...ins, perguntas: [...(ins.perguntas || []), p].slice(-20) }));
    } catch (e) { setErr(e.message || String(e)); }
    finally { setOcupadoController(null); }
  }, [resultados.controller, atualizarController]);

  const gerarGeral = useCallback(async () => {
    if (!contexto || !garantirApiKey()) return;
    const { vendas, dre, fluxo } = resultados;
    if (!vendas || !dre || !fluxo) { setErr('Gere primeiro as 3 análises (Vendas, DRE, Fluxo) para este mês.'); return; }
    if (dre.dados?.mascara_dre?.id && dre.dados.mascara_dre.id !== mascaraDreId) {
      setErr('A análise de DRE foi gerada com outra máscara. Gere a DRE novamente com a máscara selecionada.'); return;
    }
    if (vendas.mesKey !== mesKey || dre.mesKey !== mesKey || fluxo.mesKey !== mesKey) {
      setErr('As 3 análises precisam ser do mesmo mês de referência.'); return;
    }
    setLoadingAba('geral'); setErr(null);
    try {
      const periodoLabel = `${MESES[mesRef.mes - 1]}/${mesRef.ano}`;
      const dados = geralIA.agregarDadosDiagnosticoGeral({
        cliente: contexto.cliente,
        periodoLabel,
        vendas, dre, fluxo,
      });
      setProgress('Sintetizando as 3 análises...');
      const r = await geralIA.gerarDiagnosticoGeralIA(dados, apiKey);
      setResultados(prev => ({ ...prev, geral: { insights: r.insights, usage: r.usage, dados, mesKey } }));
      persistirResultado('geral', r, dados);
    } catch (e) { setErr(e.message || String(e)); }
    finally { setLoadingAba(null); setProgress(''); }
  }, [contexto, apiKey, mesRef, mesKey, resultados, mascaraDreId, persistirResultado]);

  const salvarChave = () => {
    salvarApiKey(tempKey.trim());
    setApiKey(tempKey.trim());
    setModalKey(false);
  };
  const limparChave = () => { limparApiKey(); setApiKey(''); setModalKey(false); };

  if (!podeUsarIA) {
    return (
      <div className="max-w-xl mx-auto mt-12 rounded-2xl border border-amber-200 bg-amber-50/50 p-8 text-center">
        <div className="mx-auto h-12 w-12 rounded-full bg-amber-100 flex items-center justify-center mb-3">
          <Lock className="h-5 w-5 text-amber-700" />
        </div>
        <h2 className="text-base font-semibold text-gray-900 mb-1">Análise com IA bloqueada</h2>
        <p className="text-[13px] text-gray-600 leading-relaxed mb-4">
          Seu usuário não tem permissão para acessar as análises com IA. Solicite ao administrador
          a permissão <strong>Análise com IA (Claude)</strong> em Cadastros &gt; Usuários do Sistema.
        </p>
        <button onClick={() => navigate('/admin/consultoria/analise-ia')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 text-white px-4 py-2 text-[12px] font-semibold transition-colors">
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar aos relatórios
        </button>
      </div>
    );
  }
  if (loading) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-blue-500" /></div>;
  }
  if (err && !contexto) {
    return <div className="text-center py-20 text-gray-500">Erro ao carregar: {err}</div>;
  }
  if (!contexto) return <div className="text-center py-20 text-gray-500">Contexto não encontrado</div>;

  const ABAS = [
    { id: 'vendas', label: 'Vendas', icon: ShoppingCart, color: 'amber' },
    { id: 'dre', label: 'DRE', icon: FileBarChart, color: 'blue' },
    { id: 'fluxo', label: 'Fluxo de Caixa', icon: Wallet, color: 'emerald' },
    { id: 'geral', label: 'Diagnóstico Geral', icon: GitBranch, color: 'violet' },
    { id: 'controller', label: 'Controller', icon: Scale, color: 'blue' },
  ];

  // Análise de DRE salva com OUTRA máscara não vale para a máscara selecionada
  // (a DRE muda com a estrutura). Análises antigas, sem o id, seguem valendo.
  const mascaraDaAnaliseDre = resultados.dre?.dados?.mascara_dre?.id;
  const resDre = resultados.dre && (!mascaraDaAnaliseDre || mascaraDaAnaliseDre === mascaraDreId)
    ? resultados.dre : null;

  const podeGerarGeral = resultados.vendas?.mesKey === mesKey
    && resDre?.mesKey === mesKey && resultados.fluxo?.mesKey === mesKey;

  const voltarHref = '/admin/consultoria/analise-ia';

  return (
    <div>
      <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }}
        className="flex items-center justify-between gap-4 mb-6 no-print">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={() => navigate(voltarHref)}
            className="flex items-center justify-center h-9 w-9 rounded-lg border border-gray-200 text-gray-500 hover:text-gray-900 hover:border-gray-300 transition-all flex-shrink-0">
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center flex-shrink-0">
            <Sparkles className="h-5 w-5 text-white" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-gray-900 truncate">
              Análise com IA{modoRede ? ' · Rede consolidada' : ''}
            </h2>
            <div className="flex items-center gap-2 text-xs text-gray-400">
              {modoRede ? <Network className="h-3 w-3" /> : <Building2 className="h-3 w-3" />}
              <span className="truncate">{modoRede ? labelRede(contextoBase.cliente?.nome, chaveApiId || asRedeId) : labelEmpresa(contexto.cliente)}</span>
              {modoRede && (
                <span className="inline-flex items-center gap-1 text-blue-600 ml-1">
                  · {contexto.empresas?.length} empresas{rotuloCategoriaIA ? ` (${rotuloCategoriaIA})` : ''}
                </span>
              )}
              {contexto.cliente?.usa_webposto && (
                <span className="inline-flex items-center gap-1 text-amber-600 ml-1">
                  <Zap className="h-2.5 w-2.5" /> Webposto
                </span>
              )}
              {isAutosystem && (
                <span className="inline-flex items-center gap-1 text-blue-600 ml-1">
                  <Network className="h-2.5 w-2.5" /> Autosystem
                </span>
              )}
            </div>
          </div>
        </div>
        <button onClick={() => { setTempKey(apiKey || ''); setModalKey(true); }}
          className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors">
          <Key className="h-3.5 w-3.5" /> {apiKey ? 'Chave configurada' : 'Configurar API key'}
        </button>
      </motion.div>

      {/* Seletor de mes + mascaras (sempre visiveis) */}
      <FiltrosFlutuantes className="mb-4" ativos={categoriaIA ? 1 : 0}>
      <div className="bg-white rounded-xl border border-gray-200/60 p-4 shadow-sm no-print">
        <div className={`grid grid-cols-1 gap-3 items-end ${categoriasPresentes.length > 0
          ? 'sm:grid-cols-[auto_1fr_1fr_1fr_auto]' : 'sm:grid-cols-[auto_1fr_1fr_auto]'}`}>
          <div>
            <label className="block text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1">Mês de referência</label>
            <div className="flex items-center gap-1 bg-gray-50 rounded-lg p-1">
              <button onClick={() => navegarMes(-1)} className="rounded-md px-2.5 py-1.5 text-xs font-medium text-gray-500 hover:bg-white hover:text-gray-800">←</button>
              <span className="px-3 text-[13px] font-semibold text-gray-800 tabular-nums whitespace-nowrap">{MESES[mesRef.mes - 1]} / {mesRef.ano}</span>
              <button onClick={() => navegarMes(1)} className="rounded-md px-2.5 py-1.5 text-xs font-medium text-gray-500 hover:bg-white hover:text-gray-800">→</button>
            </div>
          </div>
          {/* Gerar geral (rede inteira) ou por categoria de empresa — só rede com
              empresas classificadas. Cada opção tem a sua análise salva. */}
          {categoriasPresentes.length > 0 && (
            <div>
              <label className="block text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1">Gerar análise</label>
              <select value={categoriaIA} onChange={e => setCategoriaIA(e.target.value)}
                disabled={!!loadingAba}
                className="w-full h-10 rounded-lg border border-gray-200 bg-white px-2.5 text-xs disabled:opacity-60">
                <option value="">Geral — todas as empresas ({contextoBase.empresas?.length || 0})</option>
                <optgroup label="Por categoria">
                  {categoriasPresentes.map(cat => (
                    <option key={cat.key} value={cat.key}>{cat.label} ({cat.qtd})</option>
                  ))}
                </optgroup>
              </select>
            </div>
          )}
          <div>
            <label className="block text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1">Máscara DRE</label>
            <select value={mascaraDreId} onChange={e => setMascaraDreId(e.target.value)}
              className="w-full h-10 rounded-lg border border-gray-200 bg-white px-2.5 text-xs">
              {mascarasDre.length === 0 ? (
                <option value="">Nenhuma máscara configurada</option>
              ) : (
                mascarasDre.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)
              )}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1">Máscara Fluxo de Caixa</label>
            <select value={mascaraFluxoId} onChange={e => setMascaraFluxoId(e.target.value)}
              className="w-full h-10 rounded-lg border border-gray-200 bg-white px-2.5 text-xs">
              {mascarasFluxo.length === 0 ? (
                <option value="">Nenhuma máscara configurada</option>
              ) : (
                mascarasFluxo.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)
              )}
            </select>
          </div>
          <p className="text-[10.5px] text-gray-400 sm:text-right leading-tight self-center">
            Comparações:<br />YoY + trimestre + tendência 6m
          </p>
        </div>
      </div>
      </FiltrosFlutuantes>

      {/* Tabs — cadeado (Geral sem as 3 análises do mês) e bolinha verde
          (já gerada) vão no próprio rótulo. */}
      <AbasPagina rotulo="Análises com IA" ativa={tab} onTrocar={setTab}
        classePainel="p-3 sm:p-4 print:border-0 print:p-0 print:shadow-none"
        abas={ABAS.map(a => {
          const temResultado = a.id === 'dre' ? !!resDre : !!resultados[a.id];
          const bloqueada = a.id === 'geral' && !podeGerarGeral && !resultados.geral;
          return {
            id: a.id, Icon: a.icon,
            rotulo: (
              <>
                {a.label}
                {bloqueada && <Lock className="h-3 w-3 text-gray-400" />}
                {temResultado && !bloqueada && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="Análise gerada neste mês" />
                )}
              </>
            ),
          };
        })}>
        {err && (
          <div className="mb-5 rounded-lg bg-red-50 border border-red-200 p-3 flex items-start gap-2 no-print">
            <AlertCircle className="h-4 w-4 text-red-500 flex-shrink-0 mt-0.5" />
            <p className="text-xs text-red-700">{err}</p>
          </div>
        )}

        {/* Conteudo da aba */}
        {(() => {
          const periodoLabel = `${MESES[mesRef.mes - 1]}/${mesRef.ano}`;
          const empresaInfo = {
            nome: modoRede
              ? `${labelRede(contextoBase.cliente?.nome, chaveApiId || asRedeId)}${rotuloCategoriaIA ? ` · ${rotuloCategoriaIA}` : ''}`
              : labelEmpresa(contexto.cliente),
            cnpj: labelCnpj(contexto.cliente?.cnpj),
          };
          const paneProps = {
            tab, modoRede, empresa: empresaInfo, periodoLabel,
            nota: notas[tab] || '', onNotaChange, onSalvarNota: salvarNotaAba, notaStatus,
            notasItens: notasItens[tab] || {},
            onSalvarNotaItem: (chave, texto, rotulo) => salvarNotaItem(tab, chave, texto, rotulo),
          };
          if (tab === 'vendas') return (
            <PaneAnalise {...paneProps}
              titulo="Análise de Vendas"
              descricao="Diagnóstico comercial: mix por categoria e grupo, combustíveis por tipo, produtos em queda/alta, YoY + tendência 6m."
              carregando={loadingAba === 'vendas'}
              progresso={progress}
              resultado={resultados.vendas}
              onGerar={gerarVendas}
            />
          );
          if (tab === 'dre') return (
            <PaneAnalise {...paneProps}
              titulo="Análise da DRE Gerencial"
              descricao="Margens bruta e liquida, linhas críticas, custos e despesas, comparativo YoY + trimestre + tendência 6m."
              carregando={loadingAba === 'dre'}
              progresso={progress}
              resultado={resDre}
              onGerar={gerarDRE}
              aviso={!mascaraDreId ? 'Selecione uma máscara DRE para continuar' : null}
            />
          );
          if (tab === 'fluxo') return (
            <PaneAnalise {...paneProps}
              titulo="Análise do Fluxo de Caixa"
              descricao="Variação de caixa, padrão por grupo, concentracoes de risco, comparativo YoY + trimestre + tendência 6m."
              carregando={loadingAba === 'fluxo'}
              progresso={progress}
              resultado={resultados.fluxo}
              onGerar={gerarFluxo}
              aviso={!mascaraFluxoId ? 'Selecione uma máscara de Fluxo para continuar' : null}
            />
          );
          if (tab === 'geral') return (
            <PaneAnalise {...paneProps}
              titulo="Diagnóstico Geral — síntese das 3 dimensões"
              descricao="Conecta Vendas + DRE + Caixa em uma leitura integrada: gargalos, alavancas prioritarias, contradicoes e plano de 90 dias."
              carregando={loadingAba === 'geral'}
              progresso={progress}
              resultado={resultados.geral}
              onGerar={gerarGeral}
              aviso={!podeGerarGeral && !resultados.geral
                ? `Gere antes as 3 analises (Vendas/DRE/Fluxo) para ${MESES[mesRef.mes - 1]}/${mesRef.ano}. Estado atual: ${
                    [resultados.vendas?.mesKey === mesKey && 'Vendas',
                     resDre?.mesKey === mesKey && 'DRE',
                     resultados.fluxo?.mesKey === mesKey && 'Fluxo'].filter(Boolean).join(', ') || 'nenhuma'}`
                : null}
            />
          );
          if (tab === 'controller') return (
            <PaneAnalise {...paneProps}
              titulo="Controller — por que o caixa mudou"
              descricao="Investiga as causas da variação do caixa: atividades, contas e lançamentos, DRE × caixa, transferências entre empresas, capital de giro e combustíveis. Toda conclusão vem com as evidências e o grau (comprovado, provável, hipótese)."
              carregando={loadingAba === 'controller'}
              progresso={progress}
              resultado={resultados.controller}
              onGerar={gerarController}
              aviso={!mascaraFluxoId ? 'Selecione uma máscara de Fluxo para continuar' : null}
              renderResultado={(res) => (<>
                <div className="no-print">
                  <RelatorioController insights={res.insights} pacote={res.dados}
                    onInvestigar={investigarContaController} onPerguntar={perguntarAoController} ocupado={ocupadoController} sugeridas={controllerIA.PERGUNTAS_SUGERIDAS} />
                </div>
                <RelatorioControllerImpresso insights={res.insights} pacote={res.dados} empresa={paneProps.empresa} periodo={paneProps.periodoLabel} modoRede={paneProps.modoRede} nota={paneProps.nota} />
              </>)}
            />
          );
          return null;
        })()}
      </AbasPagina>

      <Modal open={modalKey} onClose={() => setModalKey(false)} title="Chave da API Anthropic" size="sm"
        footer={(
          <div className="flex gap-2 justify-end">
            {apiKey && (
              <button onClick={limparChave} className="rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50 font-medium">
                Remover chave
              </button>
            )}
            <button onClick={() => setModalKey(false)} className="rounded-lg px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 font-medium">
              Cancelar
            </button>
            <button onClick={salvarChave} disabled={!tempKey.trim()}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm text-white hover:bg-blue-700 font-medium disabled:opacity-50">
              <RefreshCw className="h-3.5 w-3.5" /> Salvar
            </button>
          </div>
        )}>
        <div className="space-y-3">
          <p className="text-[13px] text-gray-600 leading-relaxed">
            Informe sua chave de API da Anthropic. Fica salva apenas no seu navegador (localStorage).
          </p>
          <input type="password" value={tempKey} onChange={e => setTempKey(e.target.value)}
            placeholder="sk-ant-..." autoFocus
            className="w-full h-10 rounded-lg border border-gray-200 px-3 text-sm font-mono focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
        </div>
      </Modal>
    </div>
  );
}

function PaneAnalise({ titulo, descricao, carregando, progresso, resultado, onGerar, modoRede, aviso, tab, empresa, periodoLabel, nota, onNotaChange, onSalvarNota, notaStatus, notasItens, onSalvarNotaItem, renderResultado }) {
  return (
    <div>
      <div className="bg-white rounded-2xl border border-gray-200/60 p-5 shadow-sm mb-5 no-print">
        <div className="flex items-start gap-3 flex-wrap">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center flex-shrink-0">
            <Wand2 className="h-5 w-5 text-white" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-semibold text-gray-900 mb-0.5">{titulo}</h3>
            <p className="text-[12px] text-gray-500">{descricao}</p>
            {resultado?.doCache && resultado?.geradoEm && (
              <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-md px-2 py-0.5">
                <Info className="h-3 w-3" />
                Reaproveitado do banco · gerado em {new Date(resultado.geradoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} — sem novo custo de IA
              </p>
            )}
          </div>
          {resultado && (
            <button onClick={() => window.print()}
              title="Imprimir / salvar como PDF (A4 retrato)"
              className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 px-3 py-2 text-sm font-medium text-gray-700 shadow-sm transition-all flex-shrink-0">
              <Printer className="h-4 w-4" />
              Imprimir PDF
            </button>
          )}
          <button onClick={onGerar} disabled={carregando || !!aviso}
            title={aviso || undefined}
            className="flex items-center gap-2 rounded-lg bg-gradient-to-br from-blue-600 to-blue-600 hover:from-blue-700 hover:to-blue-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0">
            {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            {resultado ? 'Gerar novamente' : 'Gerar com IA'}
          </button>
        </div>
        {aviso && (
          <div className="mt-3 rounded-lg bg-amber-50 border border-amber-200 p-2.5 flex items-start gap-2">
            <AlertCircle className="h-3.5 w-3.5 text-amber-600 flex-shrink-0 mt-0.5" />
            <p className="text-[12px] text-amber-800">{aviso}</p>
          </div>
        )}
      </div>

      {carregando && (
        <div className="bg-white rounded-2xl border border-gray-200/60 px-6 py-12 text-center shadow-sm no-print">
          <Loader2 className="h-7 w-7 text-blue-500 animate-spin mx-auto mb-3" />
          <p className="text-sm font-medium text-gray-800">{progresso || 'Processando...'}</p>
          <p className="text-[11px] text-gray-400 mt-1">Análise profunda · pode levar alguns instantes</p>
        </div>
      )}

      {!carregando && !resultado && (
        <div className="bg-white rounded-2xl border border-gray-200/60 px-6 py-12 text-center shadow-sm no-print">
          <Sparkles className="h-7 w-7 text-gray-300 mx-auto mb-2" />
          <p className="text-sm text-gray-600">Clique em <strong>Gerar com IA</strong> para produzir a análise.</p>
          <div className="mt-4 rounded-lg bg-gray-50 border border-gray-100 px-4 py-2.5 text-[11px] text-gray-500 inline-flex items-start gap-2 max-w-md text-left">
            <Info className="h-3.5 w-3.5 text-gray-400 flex-shrink-0 mt-0.5" />
            <span>Apenas dados agregados trafegam. Sem vendas/lançamentos individuais nem dados pessoais.</span>
          </div>
        </div>
      )}

      {!carregando && resultado && (
        <>
          <div className="no-print bg-white rounded-2xl border border-gray-200/60 p-5 shadow-sm mb-5">
            <div className="flex items-center justify-between gap-3 mb-2">
              <div className="flex items-center gap-2">
                <FileBarChart className="h-4 w-4 text-blue-600" />
                <h4 className="text-sm font-semibold text-gray-900">Notas explicativas do consultor</h4>
              </div>
              <span className="text-[11px] text-gray-400">
                {notaStatus === 'saving' ? 'Salvando…'
                  : notaStatus === 'saved' ? 'Salvo ✓'
                  : notaStatus === 'error' ? 'Erro ao salvar' : 'Salva ao sair do campo'}
              </span>
            </div>
            <p className="text-[12px] text-gray-500 mb-2">
              Texto livre que entra no PDF entregue ao cliente — descreva o problema encontrado e o que fazer / por que aconteceu.
            </p>
            <textarea
              value={nota}
              onChange={e => onNotaChange(tab, e.target.value)}
              onBlur={() => onSalvarNota(tab)}
              rows={5}
              placeholder="Ex.: A margem da gasolina caiu 1,8pp no trimestre por causa do reajuste da distribuidora não repassado. Recomendamos revisar o preço de bomba em +R$ 0,07/L…"
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 leading-relaxed focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 resize-y"
            />
          </div>
          {renderResultado ? renderResultado(resultado) : (<>
          <div className="no-print">
            <NotasItensProvider notas={notasItens} onSalvar={onSalvarNotaItem}>
              <AnaliseIaView insights={resultado.insights} usage={resultado.usage} modoRede={modoRede} />
            </NotasItensProvider>
          </div>
          <RelatorioDissertativo
            aba={tab}
            insights={resultado.insights}
            dados={resultado.dados}
            empresa={empresa}
            periodo={periodoLabel}
            modoRede={modoRede}
            nota={nota}
            notasItens={notasItens}
          />
          </>)}
        </>
      )}
    </div>
  );
}
