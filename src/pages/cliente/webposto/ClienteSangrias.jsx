import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  Coins, Loader2, AlertCircle, Calendar, CheckCircle2,
  TrendingUp, TrendingDown, RefreshCw, Lock, History, Save, RotateCcw,
  Building2, UserPlus, X, Plus,
} from 'lucide-react';
import PageHeader from '../../../components/ui/PageHeader';
import AbasPagina from '../../../components/ui/AbasPagina';
import Toast from '../../../components/ui/Toast';
import Modal from '../../../components/ui/Modal';
import { useClienteSession } from '../../../hooks/useAuth';
import { trocarEmpresaAtiva } from '../../../lib/auth';
import CardEmpresaAtiva from '../../../components/cliente/CardEmpresaAtiva';
import * as mapService from '../../../services/mapeamentoService';
import * as qualityApi from '../../../services/qualityApiService';
import * as sangriasService from '../../../services/clienteSangriasService';
import * as contasBancariasService from '../../../services/clienteContasBancariasService';
import { formatCurrency } from '../../../utils/format';
import { SecaoRetiradas, ResumoDepositoModal } from '../../../components/sangrias/RetiradasDeposito';
import CampoData from '../../../components/ui/CampoData';
import ConsultaSangrias from '../../../components/sangrias/ConsultaSangrias';
import AvisoSemConta from '../../../components/sangrias/AvisoSemConta';
import { erroRetiradas, opcoesFuncionarioRetirada, resumoRetiradas, retiradasComFuncionario, PERMISSAO_TAREFA_DEPOSITO } from '../../../utils/sangriasDeposito';

// Usa componentes locais (nao UTC) para evitar que, a noite no Brasil,
// o "hoje UTC" ja seja o dia seguinte do "hoje local" e libere o dia atual.
function toLocalDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function hojeStr() { return toLocalDateStr(new Date()); }
function ontemStr() {
  const d = new Date(); d.setDate(d.getDate() - 1);
  return toLocalDateStr(d);
}
function formatDataBR(s) {
  if (!s) return '—';
  const [y, m, d] = String(s).split('-');
  return y && m && d ? `${d}/${m}/${y}` : s;
}

// Uma linha por funcionário + turno (caixa). Fechamentos antigos (sem
// caixaCodigo) e as manuais caem na chave só do funcionário.
const chaveLinha = (r) => `${r.funcionarioCodigo}|${r.caixaCodigo ?? (r.manual ? 'manual' : '')}`;
// Funcionário (A-Z) e, dentro dele, turno (1º, 2º…); manual por último.
const ordenarLinhas = (l) => [...l].sort((a, b) =>
  a.nome.localeCompare(b.nome) || (a.turnoOrdem ?? 99) - (b.turnoOrdem ?? 99));

export default function ClienteSangrias() {
  const session = useClienteSession();
  const cliente = session?.cliente;
  const usuario = session?.usuario;

  const [data, setData] = useState(ontemStr());
  const [fechamento, setFechamento] = useState(null); // row do supabase se ja existe
  // Última reabertura do dia pela CCI (migration 233): avisa o motivo enquanto
  // o dia está aberto de novo. Recarrega junto com o fechamento (dia/empresa).
  const [reabertura, setReabertura] = useState(null);
  const [registros, setRegistros] = useState([]); // [{ funcionarioCodigo, nome, dinheiroApurado, apresentado (input) }]
  const [responsavel, setResponsavel] = useState(usuario?.nome || '');
  const [observacoes, setObservacoes] = useState('');
  const [loadingDados, setLoadingDados] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState({ show: false, type: 'success', message: '' });
  const [historico, setHistorico] = useState([]);
  const [mostrarHistorico, setMostrarHistorico] = useState(false);
  // Quem tem só "Consultar sangrias" vê apenas a aba Consulta.
  const podeContar = (usuario?.permissoes || []).includes('sangrias');
  const [aba, setAba] = useState(podeContar ? 'contagem' : 'consulta');
  const [cienciaConfirmada, setCienciaConfirmada] = useState(false);
  const [modalConfirmacao, setModalConfirmacao] = useState(false);
  // Retiradas em dinheiro antes do depósito + responsável da tarefa de depósito
  const [retiradas, setRetiradas] = useState([]);
  const [respDeposito, setRespDeposito] = useState('');
  const podeCriarTarefa = (usuario?.permissoes || []).includes(PERMISSAO_TAREFA_DEPOSITO);
  // Catálogo de funcionários da Quality, usado no form de "adicionar
  // sangria manual" (cobre os casos em que o funcionário esqueceu de
  // registrar no sistema).
  const [funcionariosLista, setFuncionariosLista] = useState([]);
  const [novoFuncCodigo, setNovoFuncCodigo] = useState('');
  const [novoValor, setNovoValor] = useState('');

  const showToast = (type, message) => {
    setToast({ show: true, type, message });
    setTimeout(() => setToast(t => ({ ...t, show: false })), 3000);
  };

  // Reset local state ao trocar de empresa e recarrega historico
  useEffect(() => {
    if (!cliente?.id) return;
    setFechamento(null);
    setRegistros([]);
    setObservacoes('');
    setResponsavel(usuario?.nome || '');
    setError(null);
    setCienciaConfirmada(false);
    (async () => {
      try {
        const h = await sangriasService.listarHistorico(cliente.id);
        setHistorico(h);
      } catch (_) { setHistorico([]); }
    })();
  }, [cliente?.id, usuario?.nome]);

  const dataInvalida = useMemo(() => data && data >= hojeStr(), [data]);

  // Verifica se existe fechamento + carrega vendas quando data muda.
  // manter (botão Recarregar): { apresentados: { [chaveLinha]: texto }, manuais: [...] }
  // — preserva o que foi digitado e as linhas manuais; se o sistema passar a ter
  // sangria do funcionário manual, a linha vira a do sistema (apurado real)
  // mantendo o apresentado.
  const carregarDia = useCallback(async (manter = null) => {
    if (!cliente || !data) return;
    if (data >= hojeStr()) {
      setError('Data invalida. Somente dias anteriores ao dia de hoje podem ser conciliados.');
      setRegistros([]);
      setFechamento(null);
      return;
    }
    setLoadingDados(true);
    setError(null);
    setRegistros([]);
    setFechamento(null);
    setRetiradas([]);
    setRespDeposito('');
    try {
      // 1. Consulta fechamento ja salvo
      const existente = await sangriasService.buscarFechamento(cliente.id, data);
      if (existente) {
        setFechamento(existente);
        setRegistros(existente.registros || []);
        setResponsavel(existente.confirmado_por || responsavel);
        setObservacoes(existente.observacoes || '');
        return;
      }

      // 2. Sem fechamento, busca dados da API (se for Webposto)
      if (!cliente.usa_webposto || !cliente.chave_api_id || !cliente.empresa_codigo) {
        throw new Error('Esta funcionalidade requer integração Webposto configurada');
      }

      // Quais contas o admin habilitou para Sangrias?
      // Sem nenhuma marcada, nada faz sentido buscar — orienta a configurar.
      const contasHabilitadas = await contasBancariasService.listarParaSangria(cliente.chave_api_id);
      if (!contasHabilitadas || contasHabilitadas.length === 0) {
        throw new Error(
          'Nenhuma conta foi habilitada para Sangrias. Peça ao administrador para marcar as contas '
          + 'em Admin → Clientes → ícone "Classificar contas" → coluna "Sangrias".'
        );
      }
      const codigosOk = new Set(contasHabilitadas.map(c => Number(c.conta_codigo)));

      const chaves = await mapService.listarChavesApi();
      const chave = chaves.find(c => c.id === cliente.chave_api_id);
      if (!chave) throw new Error('Chave API não encontrada');

      const filtros = { dataInicial: data, dataFinal: data, empresaCodigo: cliente.empresa_codigo };
      const [sangrias, funcs, caixas] = await Promise.all([
        qualityApi.buscarSangriasCaixa(chave.chave, filtros),
        qualityApi.buscarFuncionarios(chave.chave),
        qualityApi.buscarCaixas(chave.chave, filtros).catch(() => []),
      ]);
      // caixaCodigo → turno ("1º TURNO") p/ separar as sangrias por turno.
      const turnoDoCaixa = new Map((caixas || []).map(c => [Number(c.caixaCodigo ?? c.codigo), { turno: c.turno, ordem: Number(c.turnoCodigo) || 0 }]));

      // Guarda catálogo de funcionários para usar no form de adicionar manual
      setFuncionariosLista(funcs || []);

      // Mapa funcionario_codigo → nome
      const mapaFunc = new Map();
      (funcs || []).forEach(f => mapaFunc.set(
        f.funcionarioCodigo ?? f.codigo,
        f.nome ?? f.descricao ?? `Funcionário #${f.funcionarioCodigo ?? f.codigo}`,
      ));

      // Filtra sangrias pelas contas habilitadas e agrega por funcionário + turno.
      // O endpoint SANGRIA_CAIXA não tem um campo único `valor`; a sangria
      // pode misturar vários meios (dinheiro, cheque, cartão, etc.). O total
      // bruto é a soma desses campos.
      const CAMPOS_VALOR = [
        'dinheiro', 'cheque', 'cartao', 'nota', 'cartaFrete',
        'emprestimo', 'despesa', 'chequePre', 'vale', 'transferencia',
      ];
      const SEM_FUNC = '__sem_funcionario__';
      const porFunc = new Map();
      (sangrias || []).forEach(s => {
        // Sangria SEM conta de destino (lançada depois, na retaguarda — ex.: Dona Rosa
        // II 27/11, 1º turno, R$ 385) é dinheiro do caixa igual: entra. Fora só a que
        // foi para uma conta não habilitada em Sangrias.
        if (s.contaCodigo != null && !codigosOk.has(Number(s.contaCodigo))) return;
        let valor = 0;
        for (const c of CAMPOS_VALOR) valor += Number(s[c]) || 0;
        if (valor === 0) return;
        const fcod = s.funcionarioCodigo || SEM_FUNC;
        const cx = s.caixaCodigo != null ? Number(s.caixaCodigo) : null;
        const k = `${fcod}|${cx ?? ''}`;
        const g = porFunc.get(k) || { fcod, cx, apurado: 0, semConta: 0 };
        g.apurado += valor;
        if (s.contaCodigo == null) g.semConta += valor;
        porFunc.set(k, g);
      });

      const aprMantido = manter?.apresentados || {};
      const doSistema = Array.from(porFunc.values())
        .map(({ fcod, cx, apurado, semConta }) => {
          const t = cx != null ? turnoDoCaixa.get(cx) : null;
          const r = {
            funcionarioCodigo: fcod,
            nome: fcod === SEM_FUNC
              ? 'Sem funcionário identificado'
              : (mapaFunc.get(fcod) || `Funcionário #${fcod}`),
            caixaCodigo: cx,
            turno: t?.turno || (cx != null ? `Caixa #${cx}` : ''),
            turnoOrdem: t?.ordem ?? 99,
            dinheiroApurado: Number(apurado.toFixed(2)),
            ...(semConta > 0.004 ? { semConta: Number(semConta.toFixed(2)) } : {}),
          };
          return { ...r, dinheiroApresentado: aprMantido[chaveLinha(r)] ?? '' };
        });
      const noSistema = new Set(doSistema.map(r => String(r.funcionarioCodigo)));
      const manuais = (manter?.manuais || []).filter(r => !noSistema.has(String(r.funcionarioCodigo)));
      const lista = ordenarLinhas([...doSistema, ...manuais]);

      setRegistros(lista);
      if (lista.length === 0) {
        setError(
          `Nenhuma sangria encontrada nas ${contasHabilitadas.length} conta(s) habilitada(s) para esta data.`
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingDados(false);
    }
  }, [cliente, data]);

  useEffect(() => { carregarDia(); }, [carregarDia]);

  const atualizarApresentado = (k, valor) => {
    setRegistros(prev => prev.map(r =>
      chaveLinha(r) === k ? { ...r, dinheiroApresentado: valor } : r
    ));
  };

  // Adiciona uma sangria manual à tabela (fluxo: o funcionário não tem
  // sangria no sistema → inclui aqui pra fechar o caixa). Entra com apurado
  // R$ 0,00 (não há lançamento) e o valor digitado como APRESENTADO (editável).
  // Não persiste em lugar nenhum — só compõe a lista local da conciliação
  // do dia, que será salva inteira em `cliente_sangrias_fechamento`.
  const adicionarSangriaManual = () => {
    const fcod = String(novoFuncCodigo || '').trim();
    const txt = String(novoValor ?? '').trim();
    const valor = Number(txt.replace(',', '.'));
    if (!fcod) return showToast('error', 'Selecione um funcionário.');
    if (txt !== '' && (!Number.isFinite(valor) || valor < 0)) return showToast('error', 'Informe um valor válido.');
    if (registros.some(r => String(r.funcionarioCodigo) === fcod)) {
      return showToast('error', 'Esse funcionário já está na tabela. Edite o valor apresentado direto na linha.');
    }
    const fObj = funcionariosLista.find(f =>
      String(f.funcionarioCodigo ?? f.codigo) === fcod
    );
    const nome = fObj?.nome ?? fObj?.descricao ?? `Funcionário #${fcod}`;
    setRegistros(prev => ordenarLinhas([
      ...prev,
      {
        funcionarioCodigo: isNaN(Number(fcod)) ? fcod : Number(fcod),
        nome,
        dinheiroApurado: 0,
        dinheiroApresentado: txt === '' ? '' : String(Number(valor.toFixed(2))),
        manual: true,
      },
    ]));
    setNovoFuncCodigo('');
    setNovoValor('');
    setError(null); // limpa "nenhuma sangria encontrada"
  };

  const removerSangriaManual = (k) => {
    setRegistros(prev => prev.filter(r => chaveLinha(r) !== k));
  };

  // De quem pode ter saído uma retirada: funcionários com sangria ou dinheiro contado.
  const funcsRetirada = useMemo(() => opcoesFuncionarioRetirada(
    registros.filter(r => Number(r.dinheiroApurado || 0) || Number(r.dinheiroApresentado || 0))), [registros]);

  const totais = useMemo(() => {
    let apurado = 0, apresentado = 0;
    registros.forEach(r => {
      apurado += Number(r.dinheiroApurado || 0);
      apresentado += Number(r.dinheiroApresentado || 0);
    });
    return { apurado, apresentado, diferenca: apresentado - apurado };
  }, [registros]);

  const todosPreenchidos = registros.length > 0 && registros.every(r =>
    r.dinheiroApresentado != null && String(r.dinheiroApresentado).trim() !== ''
  );

  const travado = !!fechamento;
  const idReab = cliente?.id;
  useEffect(() => {
    let vivo = true;
    setReabertura(null);
    if (idReab && data) {
      sangriasService.buscarUltimaReabertura(idReab, data)
        .then(r => { if (vivo) setReabertura(r); }).catch(() => {});
    }
    return () => { vivo = false; };
  }, [idReab, data, travado]);

  const abrirConfirmacao = () => {
    if (!cliente || travado) return;
    if (data >= hojeStr()) {
      showToast('error', 'Não e permitido salvar sangrias do dia de hoje ou futuros.');
      return;
    }
    if (!responsavel.trim()) {
      showToast('error', 'Informe o nome do responsavel pela contagem.');
      return;
    }
    const erroRet = erroRetiradas(retiradas, totais.apresentado, funcsRetirada.length);
    if (erroRet) { showToast('error', erroRet); return; }
    if (!cienciaConfirmada) {
      showToast('error', 'Confirme a ciência dos valores antes de salvar.');
      return;
    }
    setModalConfirmacao(true);
  };

  const confirmarSalvamento = async () => {
    if (!cliente || travado) return;
    try {
      setSalvando(true);
      const regsParaSalvar = registros.map(r => ({
        funcionarioCodigo: r.funcionarioCodigo,
        nome: r.nome,
        ...(r.caixaCodigo != null ? { caixaCodigo: r.caixaCodigo } : {}),
        ...(r.turno ? { turno: r.turno, turnoOrdem: r.turnoOrdem } : {}),
        ...(r.manual ? { manual: true } : {}),
        ...(r.semConta ? { semConta: r.semConta } : {}),
        dinheiroApurado: Number(r.dinheiroApurado || 0),
        dinheiroApresentado: Number(r.dinheiroApresentado || 0),
        diferenca: Number(r.dinheiroApresentado || 0) - Number(r.dinheiroApurado || 0),
      }));
      const row = await sangriasService.salvarFechamento({
        cliente_id: cliente.id,
        empresa_codigo: cliente.empresa_codigo,
        data,
        registros: regsParaSalvar,
        confirmado_por: responsavel.trim(),
        observacoes: observacoes.trim() || null,
        retiradas: totais.apresentado > 0 ? retiradasComFuncionario(retiradas, funcsRetirada) : [],
      });
      let fechado = row;
      if (podeCriarTarefa && Number(row.valor_deposito) > 0) {
        try {
          await sangriasService.criarTarefaDeposito(row.id, respDeposito);
          fechado = await sangriasService.buscarFechamento(cliente.id, data) || row;
        } catch (e) {
          showToast('error', 'Fechamento salvo, mas a tarefa de depósito não foi criada: ' + e.message);
        }
      }
      setRetiradas([]);
      setFechamento(fechado);
      setRegistros(row.registros);
      setModalConfirmacao(false);
      showToast('success', 'Fechamento confirmado e salvo.');
      // Recarrega historico
      const h = await sangriasService.listarHistorico(cliente.id);
      setHistorico(h);
    } catch (err) {
      showToast('error', 'Erro ao salvar: ' + err.message);
    } finally {
      setSalvando(false);
    }
  };

  if (!cliente) {
    return (
      <div>
        <Toast {...toast} onClose={() => setToast(t => ({ ...t, show: false }))} />
        <PageHeader title="Sangrias - Contagem de Caixa" description="Confira o dinheiro apurado e registre o apresentado por funcionário" />
        <div className="bg-white rounded-2xl border border-gray-200/60 px-6 py-16 text-center shadow-sm">
          <AlertCircle className="h-8 w-8 text-amber-500 mx-auto mb-2" />
          <p className="text-sm font-semibold text-gray-900 mb-1">Sessão sem cliente vinculado</p>
          <p className="text-xs text-gray-500 max-w-md mx-auto">
            O usuário logado não tem um cliente associado. Contate o administrador.
          </p>
        </div>
      </div>
    );
  }

  if (!cliente.usa_webposto || !cliente.chave_api_id || !cliente.empresa_codigo) {
    return (
      <div>
        <Toast {...toast} onClose={() => setToast(t => ({ ...t, show: false }))} />
        <PageHeader title="Sangrias - Contagem de Caixa" description={cliente.nome} />
        <div className="bg-white rounded-2xl border border-gray-200/60 px-6 py-16 text-center shadow-sm">
          <AlertCircle className="h-8 w-8 text-amber-500 mx-auto mb-2" />
          <p className="text-sm font-semibold text-gray-900 mb-1">Integração Webposto não configurada</p>
          <p className="text-xs text-gray-500 max-w-md mx-auto">
            Este cliente ainda não tem <strong>Webposto ativo</strong>, chave API ou código da empresa cadastrados. Contate o administrador.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <Toast {...toast} onClose={() => setToast(t => ({ ...t, show: false }))} />

      <PageHeader title="Sangrias - Contagem de Caixa" description="Confira o dinheiro apurado no sistema e registre o apresentado no fechamento de cada funcionário">
        {aba === 'contagem' && (
          <button onClick={() => setMostrarHistorico(!mostrarHistorico)}
            className="hidden sm:flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors">
            <History className="h-4 w-4" /> {mostrarHistorico ? 'Ocultar histórico' : 'Ver histórico'}
          </button>
        )}
      </PageHeader>

      {/* Contagem (lança) × Consulta (fechamentos enviados por todos os usuários) */}
      <AbasPagina rotulo="Sangrias" ativa={aba} onTrocar={setAba}
        abas={[
          ...(podeContar ? [{ id: 'contagem', rotulo: 'Contagem' }] : []),
          { id: 'consulta', rotulo: 'Consulta' },
        ]}
        direita={aba === 'contagem' && (
          <button onClick={() => setMostrarHistorico(!mostrarHistorico)} aria-pressed={mostrarHistorico}
            className={`sm:hidden flex h-12 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium ${mostrarHistorico ? 'border-blue-700 bg-blue-50 text-blue-800' : 'border-gray-200 bg-white text-gray-700'}`}>
            <History className="h-4 w-4" aria-hidden="true" /> Histórico
          </button>
        )}>
        {aba === 'consulta' ? <ConsultaSangrias empresas={session?.clientesRede || []} /> : (<>

        {/* Empresa ativa (troca inline se tiver >1 empresa e permissão) */}
        <CardEmpresaAtiva
          empresa={cliente}
          empresas={session?.clientesRede || []}
          onTrocar={usuario?.permissoes?.includes('trocar_empresa') ? trocarEmpresaAtiva : undefined}
        />

        <div className="bg-white rounded-xl border border-gray-200/60 p-4 mb-4 shadow-sm">
          <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr_auto] gap-3 items-end">
            <div>
              <span className="block text-[11px] sm:text-[10px] font-semibold text-gray-600 sm:text-gray-500 uppercase tracking-wider">Data da conciliação</span>
              {/* CampoData: gaveta com calendário grande e atalhos; só dias anteriores a hoje */}
              <CampoData value={data} onChange={(v) => v && setData(v)} max={ontemStr()} disabled={loadingDados}
                titulo="Data da conciliação" permitirLimpar={false}
                atalhos={[{ label: 'Anteontem', dias: -2 }, { label: 'Ontem', dias: -1 }]}
                className={`!h-12 sm:!h-10 !text-base sm:!text-sm ${dataInvalida ? '!border-red-300 !bg-red-50/40' : ''}`} />
              {dataInvalida && (
                <p className="mt-1 text-xs sm:text-[11px] text-red-600">Somente dias anteriores são permitidos.</p>
              )}
            </div>
            <div>
              <label className="block text-[11px] sm:text-[10px] font-semibold text-gray-600 sm:text-gray-500 uppercase tracking-wider mb-1">Responsável pela contagem</label>
              <input type="text" value={responsavel} onChange={(e) => setResponsavel(e.target.value)}
                disabled={travado} autoComplete="name" enterKeyHint="done"
                placeholder="Nome completo"
                className="w-full h-12 sm:h-10 rounded-lg border border-gray-200 px-3 text-base sm:text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-gray-50 disabled:text-gray-600" />
            </div>
            <button onClick={() => {
              qualityApi.limparCacheTransacional();
              carregarDia(travado ? null : {
                apresentados: Object.fromEntries(registros
                  .filter(r => String(r.dinheiroApresentado ?? '').trim() !== '')
                  .map(r => [chaveLinha(r), r.dinheiroApresentado])),
                manuais: registros.filter(r => r.manual),
              });
            }} disabled={loadingDados || !cliente}
              className="flex items-center justify-center gap-2 h-12 sm:h-10 rounded-lg border border-gray-200 bg-white px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 active:bg-gray-50 transition-colors disabled:opacity-50">
              {loadingDados ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Recarregar
            </button>
          </div>
        </div>

        {/* Dia reaberto pela CCI */}
        {reabertura && !travado && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex items-start gap-3">
            <RotateCcw className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-amber-900">Conferência reaberta pela CCI</p>
              <p className="text-xs text-amber-800 mt-0.5">
                Reaberta em <strong>{new Date(reabertura.reaberto_em).toLocaleString('pt-BR')}</strong>{reabertura.reaberto_por_nome ? <> por <strong>{reabertura.reaberto_por_nome}</strong></> : null}.
                Motivo: {reabertura.motivo}. Confira os valores e confirme o fechamento de novo.
              </p>
            </div>
          </div>
        )}

        {/* Aviso de fechamento */}
        {travado && (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 flex items-start gap-3">
            <Lock className="h-5 w-5 text-emerald-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-emerald-900">Fechamento confirmado</p>
              <p className="text-xs text-emerald-700 mt-0.5">
                Este dia foi fechado em <strong>{new Date(fechamento.confirmado_em).toLocaleString('pt-BR')}</strong> por <strong>{fechamento.confirmado_por || '—'}</strong>.
                Os valores não podem mais ser alterados.
              </p>
            </div>
          </div>
        )}

        {error && !travado && (
          <div className="mb-4 rounded-lg bg-amber-50 border border-amber-200 p-3 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-amber-500 flex-shrink-0 mt-0.5" />
            <p className="text-xs text-amber-700">{error}</p>
          </div>
        )}

        {loadingDados ? (
          <div className="bg-white rounded-2xl border border-gray-200/60 px-6 py-16 text-center shadow-sm">
            <Loader2 className="h-7 w-7 text-blue-500 animate-spin mx-auto mb-3" />
            <p className="text-sm font-medium text-gray-800">Buscando vendas e apuração de {formatDataBR(data)}...</p>
          </div>
        ) : registros.length === 0 ? (
          <>
            <div className="bg-white rounded-2xl border border-gray-200/60 px-6 py-12 text-center shadow-sm">
              <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center mx-auto mb-4 shadow-lg shadow-blue-500/20">
                <Coins className="h-7 w-7 text-white" />
              </div>
              <p className="text-sm font-semibold text-gray-900 mb-1">Sem registros para {formatDataBR(data)}</p>
              <p className="text-xs text-gray-500 max-w-md mx-auto">
                {error || 'Não foram encontradas sangrias neste dia.'}
              </p>
            </div>
            {/* Permite adicionar manualmente mesmo sem registros do sistema */}
            {!travado && funcionariosLista.length > 0 && (
              <FormSangriaManual
                funcionariosLista={funcionariosLista}
                registros={registros}
                novoFuncCodigo={novoFuncCodigo}
                setNovoFuncCodigo={setNovoFuncCodigo}
                novoValor={novoValor}
                setNovoValor={setNovoValor}
                onAdicionar={adicionarSangriaManual}
              />
            )}
          </>
        ) : (
          <>
            {/* Resumo */}
            <div className="grid grid-cols-3 gap-2 sm:gap-3 mb-4 sm:mb-5">
              <Kpi label="Apurado" valor={formatCurrency(totais.apurado)} icon={TrendingUp} color="emerald" />
              <Kpi label="Contado" valor={formatCurrency(totais.apresentado)} icon={CheckCircle2} color="blue" />
              <Kpi label="Diferença"
                valor={formatCurrency(totais.diferenca)}
                icon={Math.abs(totais.diferenca) < 0.01 ? CheckCircle2 : totais.diferenca > 0 ? TrendingUp : TrendingDown}
                color={Math.abs(totais.diferenca) < 0.01 ? 'emerald' : totais.diferenca > 0 ? 'amber' : 'red'}
                destaque={Math.abs(totais.diferenca) < 0.01 ? 'text-gray-900' : totais.diferenca > 0 ? 'text-amber-700' : 'text-red-700'} />
            </div>

            {/* Tabela */}
            <div className="bg-white rounded-2xl border border-gray-200/60 shadow-sm overflow-hidden">
              <div className="px-4 sm:px-5 py-3 border-b border-gray-100 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <Calendar className="h-4 w-4 text-blue-600" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-gray-800">Fechamento de {formatDataBR(data)}</h3>
                <span className="w-full sm:w-auto text-xs sm:text-[11px] text-gray-600 sm:text-gray-400">
                  <span className="hidden sm:inline">· </span>{new Set(registros.map(r => String(r.funcionarioCodigo))).size} funcionários · {registros.length} turno(s)
                </span>
              </div>

              {/* CELULAR: um card por funcionário/turno, com campo grande pro valor contado */}
              {/* Cards separados (fundo cinza entre eles) e faixa à esquerda na cor do
                  status — fica fácil ver onde termina um funcionário e começa o outro */}
              <ul className="md:hidden space-y-2.5 bg-gray-50 px-2.5 py-2.5">
                {registros.map(r => {
                  const apr = Number(r.dinheiroApresentado || 0);
                  const temApr = r.dinheiroApresentado != null && String(r.dinheiroApresentado).trim() !== '';
                  const diff = apr - Number(r.dinheiroApurado || 0);
                  const conciliado = temApr && Math.abs(diff) < 0.01;
                  const k = chaveLinha(r);
                  return (
                    <li key={k} className={`rounded-xl border border-gray-200 border-l-4 px-4 py-4 shadow-sm ${
                      !temApr ? 'border-l-gray-300' : conciliado ? 'border-l-emerald-500' : diff > 0 ? 'border-l-amber-500' : 'border-l-red-500'
                    } ${r.manual ? 'bg-amber-50' : 'bg-white'}`}>
                      <div className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-[15px] font-semibold text-gray-900 leading-snug">{r.nome}</p>
                            {r.manual && (
                              <span className="text-[10px] uppercase tracking-wider rounded-full px-1.5 py-0.5 bg-amber-100 text-amber-800 border border-amber-200 font-semibold">Manual</span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[12px] text-gray-600">{r.turno || 'Sem turno'} · cód. {r.funcionarioCodigo}</p>
                        </div>
                        <StatusSangria temApr={temApr} conciliado={conciliado} diff={diff} />
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-3 items-end">
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-600">Apurado</p>
                          <p className="mt-1 h-12 flex items-center text-base font-semibold text-gray-900 tabular-nums">{formatCurrency(r.dinheiroApurado)}</p>
                        </div>
                        <label className="block">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-600">Contado</span>
                          <input type="number" step="0.01" inputMode="decimal" enterKeyHint="next"
                            value={r.dinheiroApresentado ?? ''}
                            onChange={(e) => atualizarApresentado(k, e.target.value)}
                            disabled={travado} placeholder="0,00"
                            aria-label={`Valor contado de ${r.nome}${r.turno ? ` (${r.turno})` : ''}`}
                            className="mt-1 w-full h-12 rounded-lg border border-gray-300 px-3 text-base font-semibold text-right tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-gray-50 disabled:border-gray-200 disabled:text-gray-700" />
                        </label>
                      </div>
                      {r.semConta > 0 && <AvisoSemConta valor={r.semConta} className="mt-2" />}
                      {(temApr || (r.manual && !travado)) && (
                        <div className="mt-2 flex items-center justify-between gap-2">
                          {temApr ? (
                            <p className={`text-sm font-semibold tabular-nums ${conciliado ? 'text-gray-700' : diff > 0 ? 'text-amber-700' : 'text-red-700'}`}>
                              Diferença: {formatCurrency(diff)}
                            </p>
                          ) : <span />}
                          {r.manual && !travado && (
                            <button onClick={() => removerSangriaManual(k)}
                              className="-mr-2 inline-flex h-10 items-center gap-1 rounded-lg px-3 text-[13px] font-medium text-red-700 active:bg-red-50">
                              <X className="h-4 w-4" aria-hidden="true" /> Remover
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="md:hidden flex items-center justify-between border-t border-gray-200 bg-gray-50/60 px-4 py-3 text-sm">
                <span className="font-semibold text-gray-700">Diferença total</span>
                <span className={`font-bold tabular-nums ${
                  Math.abs(totais.diferenca) < 0.01 ? 'text-gray-900' : totais.diferenca > 0 ? 'text-amber-700' : 'text-red-700'}`}>{formatCurrency(totais.diferenca)}</span>
              </div>

              {/* DESKTOP: tabela */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50/80 border-b border-gray-100">
                    <tr className="text-left text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
                      <th className="px-4 py-3">Funcionário</th>
                      <th className="px-4 py-3">Turno</th>
                      <th className="px-4 py-3 text-right">Dinheiro apurado</th>
                      <th className="px-4 py-3 text-right">Apresentado (contado)</th>
                      <th className="px-4 py-3 text-right">Diferença</th>
                      <th className="px-4 py-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {registros.map(r => {
                      const apr = Number(r.dinheiroApresentado || 0);
                      const temApr = r.dinheiroApresentado != null && String(r.dinheiroApresentado).trim() !== '';
                      const diff = apr - Number(r.dinheiroApurado || 0);
                      const conciliado = temApr && Math.abs(diff) < 0.01;
                      return (
                        <tr key={chaveLinha(r)} className={`hover:bg-gray-50/60 ${r.manual ? 'bg-amber-50/30' : ''}`}>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <div className={`h-8 w-8 rounded-full flex items-center justify-center text-white text-[11px] font-semibold flex-shrink-0 ${
                                r.manual
                                  ? 'bg-gradient-to-br from-amber-500 to-amber-600'
                                  : 'bg-gradient-to-br from-blue-500 to-blue-600'
                              }`}>
                                {(r.nome || '?').charAt(0)}
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <p className="text-sm font-medium text-gray-900">{r.nome}</p>
                                  {r.manual && (
                                    <span className="inline-flex items-center gap-0.5 text-[9.5px] uppercase tracking-wider rounded-full px-1.5 py-0.5 bg-amber-100 text-amber-700 border border-amber-200 font-semibold">
                                      Manual
                                    </span>
                                  )}
                                </div>
                                <p className="text-[10px] text-gray-400 font-mono">#{r.funcionarioCodigo}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">{r.turno || '—'}</td>
                          <td className="px-4 py-3 text-right font-mono text-sm text-gray-900 tabular-nums">
                            {formatCurrency(r.dinheiroApurado)}
                            {r.semConta > 0 && <AvisoSemConta valor={r.semConta} className="mt-1 justify-end" />}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <input type="number" step="0.01" inputMode="decimal"
                              value={r.dinheiroApresentado ?? ''}
                              onChange={(e) => atualizarApresentado(chaveLinha(r), e.target.value)}
                              disabled={travado}
                              placeholder="0,00"
                              className="w-32 h-9 rounded-lg border border-gray-200 px-3 text-sm font-mono text-right focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-gray-50 disabled:text-gray-600" />
                          </td>
                          <td className={`px-4 py-3 text-right font-mono text-sm tabular-nums font-semibold ${
                            !temApr ? 'text-gray-300'
                              : conciliado ? 'text-emerald-600'
                              : diff > 0 ? 'text-amber-600'
                              : 'text-red-600'
                          }`}>
                            {temApr ? formatCurrency(diff) : '—'}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <div className="inline-flex items-center gap-1.5">
                              {!temApr ? (
                                <span className="text-[10px] rounded-full px-2 py-0.5 bg-gray-100 text-gray-500">Pendente</span>
                              ) : conciliado ? (
                                <span className="inline-flex items-center gap-1 text-[10px] rounded-full px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <CheckCircle2 className="h-2.5 w-2.5" /> OK
                                </span>
                              ) : diff > 0 ? (
                                <span className="inline-flex items-center gap-1 text-[10px] rounded-full px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200">
                                  <TrendingUp className="h-2.5 w-2.5" /> Sobra
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] rounded-full px-2 py-0.5 bg-red-50 text-red-700 border border-red-200">
                                  <TrendingDown className="h-2.5 w-2.5" /> Falta
                                </span>
                              )}
                              {r.manual && !travado && (
                                <button onClick={() => removerSangriaManual(chaveLinha(r))}
                                  title="Remover sangria manual"
                                  className="h-5 w-5 inline-flex items-center justify-center rounded text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors">
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-gray-50/60 border-t border-gray-200">
                    <tr className="text-sm font-semibold">
                      <td className="px-4 py-3 text-gray-700" colSpan={2}>Totais</td>
                      <td className="px-4 py-3 text-right font-mono text-gray-900 tabular-nums">{formatCurrency(totais.apurado)}</td>
                      <td className="px-4 py-3 text-right font-mono text-gray-900 tabular-nums">{formatCurrency(totais.apresentado)}</td>
                      <td className={`px-4 py-3 text-right font-mono tabular-nums ${
                        Math.abs(totais.diferenca) < 0.01 ? 'text-emerald-600'
                          : totais.diferenca > 0 ? 'text-amber-600'
                          : 'text-red-600'
                      }`}>{formatCurrency(totais.diferenca)}</td>
                      <td className="px-4 py-3"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Adicionar sangria manual */}
            {!travado && (
              <FormSangriaManual
                funcionariosLista={funcionariosLista}
                registros={registros}
                novoFuncCodigo={novoFuncCodigo}
                setNovoFuncCodigo={setNovoFuncCodigo}
                novoValor={novoValor}
                setNovoValor={setNovoValor}
                onAdicionar={adicionarSangriaManual}
              />
            )}

            <SecaoRetiradas travado={travado} fechamento={fechamento} retiradas={retiradas} setRetiradas={setRetiradas} funcionarios={funcsRetirada}
              totalApresentado={totais.apresentado} podeCriarTarefa={podeCriarTarefa} clienteId={cliente?.id} showToast={showToast}
              onTarefaCriada={async () => setFechamento(await sangriasService.buscarFechamento(cliente.id, data))} />

            {/* Observacoes + Ciencia + Botão confirmar */}
            {!travado && (
              <div className="mt-4 bg-white rounded-xl border border-gray-200/60 p-4 shadow-sm space-y-4">
                <div>
                  <label className="block text-[11px] sm:text-[10px] font-semibold text-gray-600 sm:text-gray-500 uppercase tracking-wider mb-1">Observações (opcional)</label>
                  <textarea rows={2} value={observacoes} onChange={(e) => setObservacoes(e.target.value)}
                    placeholder="Alguma nota sobre o fechamento deste dia"
                    className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-base sm:text-sm resize-none focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                </div>

                {/* Ciencia */}
                <label className={`flex items-start gap-3 rounded-lg border-2 p-3 cursor-pointer transition-all ${
                  cienciaConfirmada ? 'border-emerald-300 bg-emerald-50/50' : 'border-gray-200 bg-gray-50/40 hover:border-gray-300'
                }`}>
                  <input type="checkbox" checked={cienciaConfirmada}
                    onChange={(e) => setCienciaConfirmada(e.target.checked)}
                    className="mt-0.5 h-5 w-5 sm:h-4 sm:w-4 flex-shrink-0 rounded border-gray-300 text-emerald-600 focus:ring-emerald-400" />
                  <div className="flex-1">
                    <p className={`text-sm font-medium ${cienciaConfirmada ? 'text-emerald-900' : 'text-gray-800'}`}>
                      Declaro que conferi pessoalmente os valores apresentados
                    </p>
                    <p className="text-xs sm:text-[11px] text-gray-600 sm:text-gray-500 mt-0.5">
                      Confirmo que o dinheiro apresentado por cada funcionário foi contado fisicamente
                      e que todos os valores digitados estao corretos. Após salvar, os dados ficam travados.
                    </p>
                  </div>
                </label>

                {/* Status + Botão (celular: botão largo; dica do que falta) */}
                {!cienciaConfirmada && (
                  <p className="sm:hidden -mb-1 text-xs text-gray-600">Marque a declaração acima para habilitar o envio.</p>
                )}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-gray-100">
                  <div className="text-xs text-gray-500">
                    {todosPreenchidos ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Todos os funcionários preenchidos
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-amber-600">
                        <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" /> Funcionários em branco serão salvos como R$ 0,00
                      </span>
                    )}
                  </div>
                  <button onClick={abrirConfirmacao}
                    disabled={salvando || !responsavel.trim() || !cienciaConfirmada}
                    className="flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-blue-700 hover:bg-blue-800 px-5 h-12 sm:h-auto sm:py-2.5 text-base sm:text-sm font-semibold text-white shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    title={!cienciaConfirmada ? 'Marque a declaração de ciência para habilitar' : undefined}>
                    {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    Confirmar e salvar
                  </button>
                </div>
              </div>
            )}

            {travado && fechamento?.observacoes && (
              <div className="mt-4 bg-white rounded-xl border border-gray-200/60 p-4 shadow-sm">
                <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1">Observacoes</p>
                <p className="text-sm text-gray-700">{fechamento.observacoes}</p>
              </div>
            )}
          </>
        )}

        {/* Historico */}
        {mostrarHistorico && (
          <div className="mt-6 bg-white rounded-2xl border border-gray-200/60 shadow-sm overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-100 flex items-center gap-2">
              <History className="h-4 w-4 text-blue-500" />
              <h3 className="text-sm font-semibold text-gray-800">Histórico de fechamentos</h3>
              <span className="text-[11px] text-gray-400">· {historico.length} registros</span>
            </div>
            {historico.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm text-gray-500">Nenhum fechamento registrado ainda.</p>
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {historico.map(h => {
                  const conciliado = Math.abs(Number(h.total_diferenca || 0)) < 0.01;
                  return (
                    <button key={h.id} onClick={() => { setData(h.data); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                      className="w-full flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-2 px-4 sm:px-5 py-3.5 sm:py-3 hover:bg-gray-50/60 active:bg-gray-50 transition-colors text-left">
                      <Calendar className="h-4 w-4 text-blue-600 flex-shrink-0" />
                      <div className="flex-1 min-w-0 basis-[calc(100%-2rem)] sm:basis-auto">
                        <p className="text-sm font-medium text-gray-900">{formatDataBR(h.data)}</p>
                        <p className="text-xs sm:text-[11px] text-gray-600 sm:text-gray-400">
                          Confirmado em {new Date(h.confirmado_em).toLocaleString('pt-BR')} por {h.confirmado_por || '—'}
                        </p>
                      </div>
                      <div className="ml-8 sm:ml-0 text-left sm:text-right">
                        <p className="text-[10px] text-gray-500 sm:text-gray-400 uppercase tracking-wider">Apresentado</p>
                        <p className="text-sm font-mono text-gray-900 tabular-nums">{formatCurrency(h.total_apresentado)}</p>
                      </div>
                      <div className="text-left sm:text-right">
                        <p className="text-[10px] text-gray-500 sm:text-gray-400 uppercase tracking-wider">Diferença</p>
                        <p className={`text-sm font-mono font-semibold tabular-nums ${
                          conciliado ? 'text-emerald-600'
                            : Number(h.total_diferenca) > 0 ? 'text-amber-600'
                            : 'text-red-600'
                        }`}>{formatCurrency(h.total_diferenca)}</p>
                      </div>
                      <Lock className="ml-auto sm:ml-0 h-3.5 w-3.5 text-emerald-600 flex-shrink-0" aria-label="Fechado" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Modal de confirmacao */}
        <Modal open={modalConfirmacao} onClose={() => !salvando && setModalConfirmacao(false)}
          title="Confirmar fechamento de sangria" size="md"
          footer={(
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3">
              <button onClick={() => setModalConfirmacao(false)} disabled={salvando}
                className="h-11 sm:h-auto rounded-lg px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50">
                Revisar novamente
              </button>
              <button onClick={confirmarSalvamento}
                disabled={salvando || (podeCriarTarefa && resumoRetiradas(retiradas, totais.apresentado).deposito > 0 && !respDeposito)}
                className="flex items-center justify-center gap-2 rounded-lg bg-blue-700 hover:bg-blue-800 px-5 h-12 sm:h-auto sm:py-2.5 text-base sm:text-sm font-semibold text-white shadow-sm disabled:opacity-50 disabled:cursor-not-allowed">
                {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Sim, confirmar e salvar
              </button>
            </div>
          )}>
          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              Revise os dados antes de confirmar. Após salvar, o fechamento fica travado e os valores não podem mais ser alterados.
            </p>

            <div className="rounded-lg border border-gray-200 bg-gray-50/40 p-4 space-y-2.5">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Empresa</span>
                <span className="font-medium text-gray-900 text-right truncate max-w-[60%]">{cliente?.nome}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Data</span>
                <span className="font-medium text-gray-900">{formatDataBR(data)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Responsavel</span>
                <span className="font-medium text-gray-900 text-right truncate max-w-[60%]">{responsavel || '—'}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Funcionários</span>
                <span className="font-medium text-gray-900">{registros.length}</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-gray-200 bg-white p-2.5 sm:p-3 min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-gray-500">Apurado</p>
                <p className="text-sm font-mono font-semibold text-gray-900 tabular-nums mt-0.5">{formatCurrency(totais.apurado)}</p>
              </div>
              <div className="rounded-lg border border-gray-200 bg-white p-2.5 sm:p-3 min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-gray-500">Contado</p>
                <p className="text-sm font-mono font-semibold text-gray-900 tabular-nums mt-0.5">{formatCurrency(totais.apresentado)}</p>
              </div>
              <div className={`rounded-lg border p-3 ${
                Math.abs(totais.diferenca) < 0.01 ? 'border-emerald-200 bg-emerald-50/40'
                  : totais.diferenca > 0 ? 'border-amber-200 bg-amber-50/40'
                  : 'border-red-200 bg-red-50/40'
              }`}>
                <p className="text-[10px] uppercase tracking-wider text-gray-500">Diferença</p>
                <p className={`text-sm font-mono font-semibold tabular-nums mt-0.5 ${
                  Math.abs(totais.diferenca) < 0.01 ? 'text-emerald-700'
                    : totais.diferenca > 0 ? 'text-amber-700'
                    : 'text-red-700'
                }`}>{formatCurrency(totais.diferenca)}</p>
              </div>
            </div>

            <ResumoDepositoModal retiradas={retiradas} totalApresentado={totais.apresentado} podeCriarTarefa={podeCriarTarefa}
              clienteId={cliente?.id} respDeposito={respDeposito} setRespDeposito={setRespDeposito} />

            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
              <AlertCircle className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="text-[11px] text-amber-800">
                Declaracao de ciência confirmada. Esta ação não pode ser desfeita.
              </p>
            </div>
          </div>
        </Modal>
        </>)}
      </AbasPagina>
    </div>
  );
}

// Pílula de status da linha (celular). Mesma regra da tabela.
function StatusSangria({ temApr, conciliado, diff }) {
  if (!temApr) return <span className="flex-shrink-0 text-[11px] font-medium rounded-full px-2 py-1 bg-gray-100 text-gray-700">Pendente</span>;
  if (conciliado) return (
    <span className="flex-shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold rounded-full px-2 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200">
      <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> OK
    </span>
  );
  return diff > 0 ? (
    <span className="flex-shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold rounded-full px-2 py-1 bg-amber-50 text-amber-800 border border-amber-200">
      <TrendingUp className="h-3 w-3" aria-hidden="true" /> Sobra
    </span>
  ) : (
    <span className="flex-shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold rounded-full px-2 py-1 bg-red-50 text-red-800 border border-red-200">
      <TrendingDown className="h-3 w-3" aria-hidden="true" /> Falta
    </span>
  );
}

function Kpi({ label, valor, icon: Icon, color, destaque }) {
  const colors = {
    blue:    'bg-blue-50 text-blue-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber:   'bg-amber-50 text-amber-600',
    red:     'bg-red-50 text-red-600',
  };
  return (
    <motion.div initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
      className="bg-white rounded-xl border border-gray-200/60 p-2.5 sm:p-4 shadow-sm min-w-0">
      <div className="flex items-center justify-between mb-1 sm:mb-1.5">
        <p className="text-[10px] text-gray-600 sm:text-gray-500 font-medium uppercase tracking-wide sm:tracking-wider leading-tight">{label}</p>
        <div className={`hidden sm:flex h-7 w-7 rounded-md items-center justify-center ${colors[color]}`}>
          <Icon className="h-3.5 w-3.5" />
        </div>
      </div>
      <p className={`text-[13px] sm:text-lg font-bold tabular-nums truncate ${destaque || 'text-gray-900'}`}>{valor}</p>
    </motion.div>
  );
}

// ============================================================
// Form de "Adicionar sangria manual" — usado quando o funcionário
// esqueceu de registrar a sangria no sistema e o endpoint não
// retornou o valor. A linha entra na tabela acima marcada como
// `manual: true` (UI âmbar + botão remover).
// ============================================================
function FormSangriaManual({
  funcionariosLista, registros,
  novoFuncCodigo, setNovoFuncCodigo,
  novoValor, setNovoValor,
  onAdicionar,
}) {
  // Funcionários ativos (ou todos) que ainda não estão na tabela
  const jaNaTabela = new Set(registros.map(r => String(r.funcionarioCodigo)));
  const disponiveis = (funcionariosLista || [])
    .map(f => ({
      codigo: f.funcionarioCodigo ?? f.codigo,
      nome:   f.nome ?? f.descricao ?? `Funcionário #${f.funcionarioCodigo ?? f.codigo}`,
      ativo:  f.ativo !== false && f.inativo !== true,
    }))
    .filter(f => f.codigo != null && f.ativo && !jaNaTabela.has(String(f.codigo)))
    .sort((a, b) => a.nome.localeCompare(b.nome));

  // valor (apresentado) é opcional e pode ser zero
  const podeAdicionar =
    !!novoFuncCodigo
    && !(Number(String(novoValor).replace(',', '.')) < 0);

  return (
    <div className="mt-4 bg-white rounded-xl border border-dashed border-amber-300 bg-amber-50/20 p-4 shadow-sm">
      <div className="flex items-start gap-2 mb-3">
        <div className="h-7 w-7 rounded-lg bg-amber-100 flex items-center justify-center flex-shrink-0">
          <UserPlus className="h-3.5 w-3.5 text-amber-700" />
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="text-sm font-semibold text-gray-900">Adicionar sangria manual</h4>
          <p className="sm:hidden text-xs text-gray-600 leading-relaxed">
            Para funcionário sem sangria no sistema. O valor entra como <strong className="text-amber-800">contado</strong>.
          </p>
          <p className="hidden sm:block text-[11.5px] text-gray-500 leading-relaxed">
            Use quando o funcionário não tem sangria no sistema. Entra com apurado R$ 0,00 e o valor como
            <strong className="text-amber-700"> apresentado (contado)</strong>, que pode ser alterado na linha. Se o sistema
            passar a ter a sangria, ao recarregar a linha assume o valor apurado do sistema.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px_auto] gap-2">
        <select value={novoFuncCodigo} onChange={(e) => setNovoFuncCodigo(e.target.value)} aria-label="Funcionário"
          className="h-12 sm:h-10 rounded-lg border border-gray-200 px-3 text-base sm:text-sm text-gray-800 bg-white focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-100">
          <option value="">Selecione o funcionário...</option>
          {disponiveis.map(f => (
            <option key={f.codigo} value={f.codigo}>
              {f.nome} (#{f.codigo})
            </option>
          ))}
        </select>
        <input type="number" inputMode="decimal" step="0.01" min="0"
          value={novoValor} onChange={(e) => setNovoValor(e.target.value)}
          placeholder="Valor contado" aria-label="Valor contado"
          className="h-12 sm:h-10 rounded-lg border border-gray-200 px-3 text-base sm:text-sm text-right tabular-nums text-gray-900 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-100" />
        <button type="button" onClick={onAdicionar} disabled={!podeAdicionar}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 px-4 h-12 sm:h-10 text-base sm:text-sm font-semibold text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
          <Plus className="h-4 w-4" /> Adicionar
        </button>
      </div>

      {disponiveis.length === 0 && funcionariosLista.length > 0 && (
        <p className="mt-2 text-[11px] text-gray-500 italic">
          Todos os funcionários ativos já estão na tabela.
        </p>
      )}
    </div>
  );
}
