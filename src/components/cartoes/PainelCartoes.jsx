// Consultoria › Análise de cartões › aba Painel.
// Topo: Em atraso / Recebíveis hoje / Em aberto (ao vivo) + Taxa média do mês
// (liquidados, taxa ÷ bruto). Gráfico da taxa média dos últimos 12 meses por tipo.
// Abas: Em atraso · A vencer (ao vivo) · Liquidados · Análise gráfica (mês escolhido).
// Liquidados vêm do nosso banco (cci_cartao_liquidado_dia); o que faltar dos 12 meses
// é importado na primeira abertura, com progresso. Regras em utils/cartoesPainel.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, CalendarClock, CalendarDays, ChevronDown, ChevronRight, Clock, Loader2, Percent, RefreshCw,
} from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import * as painelService from '../../services/cartoesPainelService';
import { lerCache, salvarCache, ultimaAtualizacao, chaveEscopo } from '../../services/webpostoCacheV3';
import {
  TIPO, criarClassificador, agregarAbertos, agregarLiquidados, serieMensalPorTipo, serieDiariaPorTipo,
  mesesFaltando, blocosDeMeses, taxaPct,
} from '../../utils/cartoesPainel';
import { formatCurrency } from '../../utils/format';
import { hojeBR } from '../../utils/dataBR';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const ABAS = [
  { id: 'atraso', rotulo: 'Recebíveis em atraso' },
  { id: 'vencer', rotulo: 'Recebíveis a vencer' },
  { id: 'liquidados', rotulo: 'Cartões liquidados' },
  { id: 'grafica', rotulo: 'Análise gráfica' },
];
// Em aberto é ao vivo: cache só para abrir na hora; passou disso, recarrega.
const ABERTOS_FRESCO_MS = 30 * 60 * 1000;

const pct = (v, casas = 2) => (v == null ? '–' : `${v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`);
const moeda = (v) => (Math.abs(v || 0) < 0.005 ? '–' : formatCurrency(v));
const dataBR = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
const diaMes = (iso) => { const [, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}`; };
const horaBR = (ms) => (ms ? new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

export default function PainelCartoes({ rede, chave, empresas }) {
  const hoje = hojeBR();
  const mesAtual = `${hoje.slice(0, 7)}-01`;
  const [mes, setMes] = useState(mesAtual);
  const [aba, setAba] = useState('atraso');
  const [cadastro, setCadastro] = useState(null);
  const [erroCadastro, setErroCadastro] = useState('');

  const tipoRede = rede?.tipo;
  const redeId = rede?.id;
  const codigos = useMemo(() => empresas.map(e => Number(e.empresa_codigo)).sort((a, b) => a - b), [empresas]);
  const chaveCodigos = codigos.join(',');

  // Cadastro (modalidade/frota) da rede: define o tipo de cada cartão.
  useEffect(() => {
    if (!redeId) return undefined;
    let vivo = true;
    setCadastro(null); setErroCadastro('');
    painelService.carregarCadastro({ tipo: tipoRede, redeId })
      .then(c => { if (vivo) setCadastro(c); })
      .catch(e => { if (vivo) { setErroCadastro(e.message); setCadastro({ administradoras: [], contasCartao: [], contasCategoria: [] }); } });
    return () => { vivo = false; };
  }, [tipoRede, redeId]);

  const classificar = useMemo(() => (cadastro ? criarClassificador(cadastro) : null), [cadastro]);

  // ─── Em aberto (ao vivo, com cache para abrir na hora) ────────────────────
  const paginaAbertos = useMemo(() => chaveEscopo('cartoes-abertos', { empresas: codigos, de: hoje, ate: hoje }), [chaveCodigos, hoje]); // eslint-disable-line react-hooks/exhaustive-deps
  const [abertos, setAbertos] = useState(null);
  const [abertosEm, setAbertosEm] = useState(null);
  const [carregandoAbertos, setCarregandoAbertos] = useState(false);
  const [erroAbertos, setErroAbertos] = useState('');
  const pedidoAbertos = useRef(0);

  const carregarAbertos = useCallback(async (forcar = false) => {
    if (!cadastro || !codigos.length) return;
    const n = ++pedidoAbertos.current;
    const cache = lerCache(paginaAbertos, redeId);
    const em = ultimaAtualizacao(paginaAbertos, redeId);
    if (cache) { setAbertos(cache); setAbertosEm(em); }
    else setAbertos(null);
    if (!forcar && cache && em && Date.now() - em < ABERTOS_FRESCO_MS) return;
    setCarregandoAbertos(true); setErroAbertos('');
    try {
      const dados = await painelService.carregarAbertos({
        tipo: tipoRede, redeId, chave, empresas, contasCategoria: cadastro.contasCategoria,
      });
      if (n !== pedidoAbertos.current) return;
      salvarCache(paginaAbertos, redeId, dados);
      setAbertos(dados); setAbertosEm(Date.now());
    } catch (e) {
      if (n === pedidoAbertos.current) setErroAbertos(e.message || 'Falha ao buscar os cartões em aberto.');
    } finally {
      if (n === pedidoAbertos.current) setCarregandoAbertos(false);
    }
  }, [cadastro, codigos.length, paginaAbertos, redeId, tipoRede, chave, empresas]);

  useEffect(() => { carregarAbertos(false); }, [carregarAbertos]);

  // ─── Liquidados (banco) + importação do que faltar ─────────────────────────
  const [liq, setLiq] = useState(null);
  const [carregandoLiq, setCarregandoLiq] = useState(false);
  const [erroLiq, setErroLiq] = useState('');
  const [importando, setImportando] = useState(null); // { feitos, total }
  const pedidoLiq = useRef(0);

  const lerLiq = useCallback(async (n) => {
    const r = await painelService.lerLiquidados({ tipo: tipoRede, redeId, empresas, mes });
    if (n === pedidoLiq.current) setLiq(r);
    return r;
  }, [tipoRede, redeId, empresas, mes]);

  const importar = useCallback(async (blocos, n) => {
    setImportando({ feitos: 0, total: blocos.length });
    for (let i = 0; i < blocos.length; i++) {
      if (n !== pedidoLiq.current) return;
      await painelService.importarLiquidados({ tipo: tipoRede, redeId, empresas, de: blocos[i].de, ate: blocos[i].ate });
      if (n === pedidoLiq.current) setImportando({ feitos: i + 1, total: blocos.length });
    }
  }, [tipoRede, redeId, empresas]);

  useEffect(() => {
    if (!redeId || !codigos.length) return;
    const n = ++pedidoLiq.current;
    setLiq(null); setErroLiq(''); setImportando(null); setCarregandoLiq(true);
    (async () => {
      try {
        const r = await lerLiq(n);
        if (n !== pedidoLiq.current) return;
        setCarregandoLiq(false);
        // Meses que faltam (até o mês corrente) + os últimos dias do mês corrente.
        const faltam = mesesFaltando(r.importados, codigos, mes).filter(m => m <= mesAtual);
        // Autosystem: 1 mês por chamada (consulta no banco do cliente); Webposto: 3.
        const blocos = blocosDeMeses(faltam, hoje, tipoRede === 'autosystem' ? 1 : 3);
        if (mes === mesAtual && !faltam.includes(mesAtual)) {
          const de = hojeBR(-3) < mesAtual ? mesAtual : hojeBR(-3);
          blocos.push({ de, ate: hoje });
        }
        if (!blocos.length) return;
        await importar(blocos, n);
        if (n === pedidoLiq.current) await lerLiq(n);
      } catch (e) {
        if (n === pedidoLiq.current) setErroLiq(e.message || 'Falha ao carregar os cartões liquidados.');
      } finally {
        if (n === pedidoLiq.current) { setCarregandoLiq(false); setImportando(null); }
      }
    })();
  }, [redeId, chaveCodigos, mes]); // eslint-disable-line react-hooks/exhaustive-deps

  const reimportarMes = async () => {
    const n = ++pedidoLiq.current;
    const [y, m] = mes.split('-').map(Number);
    const fim = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    setErroLiq('');
    try {
      await importar([{ de: mes, ate: fim < hoje ? fim : hoje }], n);
      await lerLiq(n);
    } catch (e) {
      if (n === pedidoLiq.current) setErroLiq(e.message);
    } finally {
      if (n === pedidoLiq.current) setImportando(null);
    }
  };

  // ─── Modelos ───────────────────────────────────────────────────────────────
  const mAbertos = useMemo(() => (abertos && classificar ? agregarAbertos(abertos, classificar, hoje) : null), [abertos, classificar, hoje]);
  const mLiq = useMemo(() => (liq && classificar ? agregarLiquidados(liq.dias, classificar) : null), [liq, classificar]);
  const serie12 = useMemo(() => (liq && classificar ? serieMensalPorTipo(liq.meses, classificar, mes) : null), [liq, classificar, mes]);

  // Cartões sem modalidade cadastrada (tipo deduzido do nome ou não classificado).
  const semCadastro = useMemo(() => {
    if (!classificar) return [];
    const vistos = new Map();
    const ver = (cartao, nome) => { const c = classificar(cartao, nome); if (c.porNome) vistos.set(String(cartao), c); };
    (liq?.meses || []).forEach(r => ver(r.cartao, r.cartao_nome));
    (abertos?.vencer || []).forEach(r => ver(r.cartao, r.nome));
    (abertos?.atraso || []).forEach(r => ver(r.cartao, r.nome));
    return [...vistos.values()];
  }, [classificar, liq, abertos]);

  const anos = useMemo(() => { const y = Number(hoje.slice(0, 4)); return [y, y - 1, y - 2]; }, [hoje]);
  const [anoSel, mesSel] = mes.split('-').map(Number);
  const trocarMes = (ano, m) => {
    const novo = `${ano}-${String(m).padStart(2, '0')}-01`;
    setMes(novo > mesAtual ? mesAtual : novo);
  };

  const t = mAbertos?.totais;
  return (
    <div className="space-y-4">
      {erroCadastro && <Aviso>{erroCadastro}</Aviso>}

      {/* Topo */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi destaque icon={AlertTriangle} rotulo="Em atraso" valor={t ? formatCurrency(t.atraso) : null}
          sub={t ? `${t.qtdAtraso.toLocaleString('pt-BR')} título(s) · vencidos nos últimos ${painelService.DIAS_VENCIDOS} dias` : ''} carregando={!t && carregandoAbertos} />
        <Kpi icon={CalendarClock} rotulo="Recebíveis hoje" valor={t ? formatCurrency(t.hoje) : null}
          sub={t ? `${t.qtdHoje.toLocaleString('pt-BR')} título(s) vencem hoje` : ''} carregando={!t && carregandoAbertos} />
        <Kpi icon={CalendarDays} rotulo="Em aberto" valor={t ? formatCurrency(t.aVencer) : null}
          sub={t ? `${t.qtdAVencer.toLocaleString('pt-BR')} título(s) a vencer depois de hoje` : ''} carregando={!t && carregandoAbertos} />
        <Kpi icon={Percent} rotulo="Taxa média" valor={mLiq ? pct(mLiq.totais.taxaPct) : null}
          sub={mLiq ? `${MESES[mesSel - 1]}/${anoSel} · taxa ÷ bruto de ${moeda(mLiq.totais.bruto)}` : ''} carregando={!mLiq && carregandoLiq} />
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500">
        <span>Em aberto ao vivo{abertosEm ? ` · atualizado em ${horaBR(abertosEm)}` : ''}</span>
        <button type="button" onClick={() => carregarAbertos(true)} disabled={carregandoAbertos || !cadastro}
          className="inline-flex items-center gap-1 font-medium text-blue-600 hover:text-blue-700 disabled:opacity-50">
          <RefreshCw className={`h-3 w-3 ${carregandoAbertos ? 'animate-spin' : ''}`} /> Atualizar em aberto
        </button>
      </p>
      {erroAbertos && <Aviso>{erroAbertos}</Aviso>}

      {semCadastro.length > 0 && (
        <Aviso tom="info">
          {semCadastro.length} cartão(ões) sem modalidade cadastrada — o tipo foi deduzido pelo nome
          {semCadastro.some(c => c.tipo === 'outros') ? ' (os não reconhecidos ficam em "Não classificado")' : ''}.
          Cadastre a modalidade em Cadastros › Clientes, na rede ({tipoRede === 'webposto' ? 'administradoras de cartão' : 'contas de cartão'}).
          <span className="mt-1 block text-[11px] text-gray-500">{semCadastro.slice(0, 8).map(c => c.nome).join(' · ')}{semCadastro.length > 8 ? ' …' : ''}</span>
        </Aviso>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        {/* Taxa média de recebimentos — 12 meses */}
        <Cartao className="xl:col-span-2" titulo="Taxa média de recebimentos"
          sub="Taxa ÷ bruto dos cartões liquidados nos últimos 12 meses, por tipo de recebimento">
          {serie12?.tipos.length
            ? <GraficoTipos pontos={serie12.pontos} tipos={serie12.tipos} eixoX="rotulo" rotuloTooltip={p => p.rotulo} />
            : <Vazio carregando={carregandoLiq || !!importando}>Sem cartões liquidados nos últimos 12 meses.</Vazio>}
        </Cartao>

        {/* Abas */}
        <Cartao className="xl:col-span-3">
          <div className="mb-3 grid grid-cols-2 gap-1.5 rounded-xl bg-gray-100 p-1 sm:grid-cols-4 dark:bg-white/5" role="tablist">
            {ABAS.map(a => (
              <button key={a.id} type="button" role="tab" aria-selected={aba === a.id} onClick={() => setAba(a.id)}
                className={`rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${aba === a.id ? 'bg-blue-700 text-white shadow-sm' : 'text-gray-600 hover:bg-white dark:text-gray-300 dark:hover:bg-white/10'}`}>
                {a.rotulo}
              </button>
            ))}
          </div>

          {(aba === 'liquidados' || aba === 'grafica') && (
            <div className="mb-3 flex flex-wrap items-end gap-2">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Ano
                <select value={anoSel} onChange={e => trocarMes(Number(e.target.value), mesSel)}
                  className="mt-0.5 block h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm normal-case tracking-normal text-gray-800">
                  {anos.map(a => <option key={a} value={a}>{a}</option>)}
                </select>
              </label>
              <label className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Mês
                <select value={mesSel} onChange={e => trocarMes(anoSel, Number(e.target.value))}
                  className="mt-0.5 block h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm normal-case tracking-normal text-gray-800">
                  {MESES.map((nome, i) => <option key={nome} value={i + 1}>{nome}</option>)}
                </select>
              </label>
              <p className="pb-1.5 text-[11px] text-gray-500">O mês vale para Liquidados, Análise gráfica e a Taxa média.</p>
              <button type="button" onClick={reimportarMes} disabled={!!importando}
                title="Busca de novo as baixas do mês no sistema (use se um ajuste antigo não apareceu)"
                className="ml-auto inline-flex h-8 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                <RefreshCw className="h-3 w-3" /> Reimportar mês
              </button>
            </div>
          )}

          {importando && (
            <p className="mb-3 flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-800">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Importando cartões liquidados do sistema… {importando.feitos}/{importando.total} bloco(s). Só acontece na primeira vez de cada mês.
            </p>
          )}
          {erroLiq && (aba === 'liquidados' || aba === 'grafica') && <Aviso>{erroLiq}</Aviso>}

          {aba === 'atraso' && <AbaAtraso m={mAbertos} carregando={carregandoAbertos} />}
          {aba === 'vencer' && <AbaVencer m={mAbertos} carregando={carregandoAbertos} />}
          {aba === 'liquidados' && <AbaLiquidados m={mLiq} carregando={carregandoLiq} />}
          {aba === 'grafica' && <AbaGrafica dias={liq?.dias} classificar={classificar} m={mLiq} carregando={carregandoLiq} />}
        </Cartao>
      </div>
    </div>
  );
}

// ─── Abas ────────────────────────────────────────────────────────────────────
function AbaAtraso({ m, carregando }) {
  const [abertos, setAbertos] = useState(() => new Set());
  const alternar = (k) => setAbertos(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  if (!m) return <Vazio carregando={carregando}>Sem dados em aberto.</Vazio>;
  if (!m.emAtraso.length) return <Vazio>Nenhum cartão em atraso.</Vazio>;
  return (
    <Tabela cab={['Tipo', 'Administradora / cartão', 'Títulos', 'Valor']}>
      {m.emAtraso.map(t => t.cartoes.map((c, i) => {
        const k = `${t.tipo}|${c.cartao}`;
        const aberto = abertos.has(k);
        return (
          <Fragment key={k}>
            <tr className="border-t border-gray-100 dark:border-white/10">
              <td className="px-2 py-1.5 align-top">{i === 0 && <RotuloTipo tipo={t.tipo} />}</td>
              <td className="px-2 py-1.5">
                <button type="button" onClick={() => alternar(k)} className="inline-flex items-center gap-1 text-left font-medium hover:text-blue-700">
                  {aberto ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}{c.nome}
                </button>
              </td>
              <Td>{c.qtd.toLocaleString('pt-BR')}</Td>
              <Td forte>{moeda(c.valor)}</Td>
            </tr>
            {aberto && (
              <tr><td />
                <td colSpan={3} className="px-2 pb-2">
                  {c.titulos.length ? (
                    <table className="w-full text-xs">
                      <thead><tr className="text-[10px] uppercase tracking-wider text-gray-500">
                        <th className="px-2 py-1 text-left font-semibold">Vencimento</th>
                        <th className="px-2 py-1 text-left font-semibold">Venda</th>
                        <th className="px-2 py-1 text-left font-semibold">Autorização</th>
                        <th className="px-2 py-1 text-right font-semibold">Valor</th>
                      </tr></thead>
                      <tbody>
                        {c.titulos.slice(0, 200).map((x, j) => (
                          <tr key={j} className="border-t border-gray-50 dark:border-white/5">
                            <td className="px-2 py-1 tabular-nums">{dataBR(x.vencto)}</td>
                            <td className="px-2 py-1 tabular-nums">{x.data ? dataBR(x.data) : '–'}</td>
                            <td className="px-2 py-1">{x.documento || '–'}</td>
                            <td className="px-2 py-1 text-right tabular-nums">{moeda(x.valor)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : <p className="text-xs text-gray-500">Detalhe indisponível (lista longa demais).</p>}
                  {c.titulos.length > 200 && <p className="mt-1 text-[11px] text-gray-500">Mostrando os 200 mais antigos de {c.titulos.length}.</p>}
                </td>
              </tr>
            )}
          </Fragment>
        );
      }))}
      <tr className="border-t-2 border-gray-200 font-semibold dark:border-white/20">
        <td className="px-2 py-2" colSpan={2}>Total</td>
        <Td>{m.totais.qtdAtraso.toLocaleString('pt-BR')}</Td>
        <Td>{moeda(m.totais.atraso)}</Td>
      </tr>
    </Tabela>
  );
}

function AbaVencer({ m, carregando }) {
  if (!m) return <Vazio carregando={carregando}>Sem dados em aberto.</Vazio>;
  const { datas, linhas, totalPorData, maisDatas } = m.aVencer;
  if (!linhas.length) return <Vazio>Nenhum cartão a vencer.</Vazio>;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="text-[10px] uppercase tracking-wider text-gray-500">
            <th className="sticky left-0 bg-white px-2 py-2 text-left font-semibold dark:bg-gray-900">Tipo</th>
            <th className="px-2 py-2 text-left font-semibold">Bandeira</th>
            {datas.map(d => <th key={d} className="whitespace-nowrap px-2 py-2 text-right font-semibold">{diaMes(d)}</th>)}
            <th className="px-2 py-2 text-right font-semibold">Total</th>
          </tr></thead>
          <tbody className="text-gray-800 dark:text-gray-200">
            {linhas.map((l, i) => (
              <tr key={l.cartao} className="border-t border-gray-100 dark:border-white/10">
                <td className="sticky left-0 bg-white px-2 py-1.5 dark:bg-gray-900">{(i === 0 || linhas[i - 1].tipo !== l.tipo) && <RotuloTipo tipo={l.tipo} />}</td>
                <td className="whitespace-nowrap px-2 py-1.5">{l.nome}</td>
                {datas.map(d => <td key={d} className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{moeda(l.porData[d])}</td>)}
                <td className="whitespace-nowrap px-2 py-1.5 text-right font-semibold tabular-nums">{moeda(l.total)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-gray-200 font-semibold dark:border-white/20">
              <td className="sticky left-0 bg-white px-2 py-2 dark:bg-gray-900" colSpan={2}>Total</td>
              {datas.map(d => <td key={d} className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{moeda(totalPorData[d])}</td>)}
              <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{moeda(m.totais.hoje + m.totais.aVencer)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {maisDatas && <p className="mt-2 text-[11px] text-gray-500">Mostrando as próximas {datas.length} datas; a coluna Total soma todas.</p>}
    </>
  );
}

function AbaLiquidados({ m, carregando }) {
  const [abertos, setAbertos] = useState(() => new Set());
  const alternar = (k) => setAbertos(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  if (!m) return <Vazio carregando={carregando}>Sem dados.</Vazio>;
  if (!m.tipos.length) return <Vazio carregando={carregando}>Nenhum cartão liquidado no mês.</Vazio>;
  const linha = (rot, v, cls = '') => (
    <>
      <td className={`px-2 py-1.5 ${cls}`}>{rot}</td>
      <Td>{moeda(v.bruto)}</Td><Td>{moeda(v.liquido)}</Td><Td>{moeda(v.taxa)}</Td><Td forte>{pct(taxaPct(v.taxa, v.bruto))}</Td>
    </>
  );
  return (
    <Tabela cab={['Tipo', 'Bandeira', 'Valor bruto', 'Valor líquido', 'Valor taxa', 'Taxa efetiva']}>
      {m.tipos.map(t => (
        <Fragment key={t.tipo}>
          {t.cartoes.map((c, i) => {
            const k = `${t.tipo}|${c.cartao}`;
            const aberto = abertos.has(k);
            return (
              <Fragment key={k}>
                <tr className="border-t border-gray-100 dark:border-white/10">
                  <td className="px-2 py-1.5 align-top">{i === 0 && <RotuloTipo tipo={t.tipo} />}</td>
                  {linha(
                    <button type="button" onClick={() => alternar(k)} className="inline-flex items-center gap-1 text-left font-medium hover:text-blue-700">
                      {aberto ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}{c.nome}
                    </button>, c)}
                </tr>
                {aberto && c.dias.map(d => (
                  <tr key={`${k}|${d.data}`} className="text-xs text-gray-600 dark:text-gray-400">
                    <td />{linha(dataBR(d.data), d, 'pl-7 tabular-nums')}
                  </tr>
                ))}
              </Fragment>
            );
          })}
          <tr className="bg-gray-50/70 text-xs font-semibold dark:bg-white/5">
            <td />{linha(`Total ${TIPO[t.tipo]?.label || ''}`, t)}
          </tr>
        </Fragment>
      ))}
      <tr className="border-t-2 border-gray-200 font-semibold dark:border-white/20">
        <td className="px-2 py-2">Total</td>{linha('', m.totais)}
      </tr>
    </Tabela>
  );
}

function AbaGrafica({ dias, classificar, m, carregando }) {
  const todos = useMemo(() => new Set((m?.tipos || []).flatMap(t => t.cartoes.map(c => c.cartao))), [m]);
  // Marcação vale para o mês carregado (`m`); trocou o mês, volta a "todos".
  const [marc, setMarc] = useState({ m: null, set: null });
  const sel = (marc.m === m && marc.set) || todos;
  const serie = useMemo(() => (dias && classificar ? serieDiariaPorTipo(dias, classificar, sel) : null), [dias, classificar, sel]);
  if (!m) return <Vazio carregando={carregando}>Sem dados.</Vazio>;
  if (!m.tipos.length) return <Vazio carregando={carregando}>Nenhum cartão liquidado no mês.</Vazio>;
  const alternar = (ids) => {
    const base = new Set(sel);
    const todosMarcados = ids.every(id => base.has(id));
    ids.forEach(id => (todosMarcados ? base.delete(id) : base.add(id)));
    setMarc({ m, set: base });
  };
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,15rem)_1fr]">
      <div className="max-h-80 overflow-y-auto pr-1 text-xs">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-500">Forma de recebimento</p>
        {m.tipos.map(t => {
          const ids = t.cartoes.map(c => c.cartao);
          const n = ids.filter(id => sel.has(id)).length;
          return (
            <div key={t.tipo} className="mb-1">
              <label className="flex items-center gap-1.5 py-0.5 font-semibold">
                <input type="checkbox" checked={n === ids.length} ref={el => { if (el) el.indeterminate = n > 0 && n < ids.length; }}
                  onChange={() => alternar(ids)} className="h-3.5 w-3.5 rounded border-gray-300" />
                <RotuloTipo tipo={t.tipo} />
              </label>
              {t.cartoes.map(c => (
                <label key={c.cartao} className="ml-5 flex items-center gap-1.5 py-0.5 text-gray-700 dark:text-gray-300">
                  <input type="checkbox" checked={sel.has(c.cartao)} onChange={() => alternar([c.cartao])} className="h-3.5 w-3.5 rounded border-gray-300" />
                  <span className="truncate" title={c.nome}>{c.nome}</span>
                </label>
              ))}
            </div>
          );
        })}
      </div>
      <div>
        <p className="mb-1 text-[11px] text-gray-500">Taxa ÷ bruto por dia de pagamento, por tipo (só os cartões marcados)</p>
        {serie?.tipos.length
          ? <GraficoTipos pontos={serie.pontos} tipos={serie.tipos} eixoX="dia" rotuloTooltip={p => dataBR(p.data)} />
          : <Vazio>Marque ao menos um cartão.</Vazio>}
      </div>
    </div>
  );
}

// ─── Peças ───────────────────────────────────────────────────────────────────
// Uma linha por tipo, eixo único em %; legenda + tooltip (a cor nunca sozinha).
function GraficoTipos({ pontos, tipos, eixoX, rotuloTooltip }) {
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={pontos} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
          <CartesianGrid stroke="#eef0f3" vertical={false} />
          <XAxis dataKey={eixoX} tick={{ fontSize: 11, fill: '#6b7280' }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: '#6b7280' }} axisLine={false} tickLine={false} width={48}
            tickFormatter={v => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`} />
          <Tooltip content={<DicaTipos rotulo={rotuloTooltip} />} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} formatter={(v) => <span className="text-gray-700">{v}</span>} />
          {tipos.map(k => (
            <Line key={k} type="monotone" dataKey={k} name={TIPO[k]?.label || k} stroke={TIPO[k]?.cor}
              strokeWidth={2} dot={{ r: 3, strokeWidth: 0, fill: TIPO[k]?.cor }} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }}
              connectNulls isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function DicaTipos({ active, payload, rotulo }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold text-gray-900">{rotulo(p)}</p>
      {payload.filter(x => x.value != null).map(x => (
        <p key={x.dataKey} className="flex items-center gap-1.5 text-gray-600">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: x.color }} />
          {x.name}: <span className="font-medium text-gray-900">{pct(x.value)}</span>
        </p>
      ))}
    </div>
  );
}

function RotuloTipo({ tipo }) {
  const t = TIPO[tipo] || TIPO.outros;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-gray-800 dark:text-gray-200">
      <span className="inline-block h-2 w-2 rounded-full" style={{ background: t.cor }} aria-hidden />{t.label}
    </span>
  );
}

function Kpi(props) {
  // (desestruturação no corpo: o lint não enxerga o uso de `Icon` como componente na assinatura)
  const { icon: Icon, rotulo, valor, sub, destaque, carregando } = props;
  return (
    <div className={`rounded-2xl border p-4 shadow-sm ${destaque ? 'border-blue-900 bg-gradient-to-br from-blue-900 to-blue-700 text-white' : 'border-gray-200/80 bg-white dark:border-white/10 dark:bg-white/5'}`}>
      <div className="flex items-start justify-between">
        <p className={`text-sm font-semibold ${destaque ? 'text-white' : 'text-gray-800 dark:text-gray-100'}`}>{rotulo}</p>
        <Icon className={`h-4 w-4 ${destaque ? 'text-blue-100' : 'text-blue-600'}`} />
      </div>
      <p className={`mt-2 text-2xl font-bold tabular-nums ${destaque ? 'text-white' : 'text-gray-900 dark:text-white'}`}>
        {carregando ? <Loader2 className="h-5 w-5 animate-spin opacity-70" /> : (valor ?? '–')}
      </p>
      {sub && <p className={`mt-1 text-[11px] ${destaque ? 'text-blue-100' : 'text-gray-500'}`}>{sub}</p>}
    </div>
  );
}

function Cartao({ titulo, sub, className = '', children }) {
  return (
    <div className={`rounded-2xl border border-gray-200/80 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/5 ${className}`}>
      {titulo && <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{titulo}</h2>}
      {sub && <p className="mb-3 mt-0.5 text-[11px] text-gray-500">{sub}</p>}
      {children}
    </div>
  );
}

function Tabela({ cab, children }) {
  return (
    <div className="max-h-[28rem] overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-white dark:bg-gray-900"><tr className="text-[10px] uppercase tracking-wider text-gray-500">
          {cab.map((c, i) => <th key={c} className={`px-2 py-2 font-semibold ${i < 2 ? 'text-left' : 'text-right'}`}>{c}</th>)}
        </tr></thead>
        <tbody className="text-gray-800 dark:text-gray-200">{children}</tbody>
      </table>
    </div>
  );
}

function Td({ children, forte }) {
  return <td className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${forte ? 'font-semibold' : ''}`}>{children}</td>;
}

function Vazio({ children, carregando }) {
  return (
    <p className="flex items-center justify-center gap-2 py-10 text-center text-sm text-gray-500">
      {carregando ? <><Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Carregando…</> : <><Clock className="h-4 w-4 text-gray-300" />{children}</>}
    </p>
  );
}

function Aviso({ children, tom = 'erro' }) {
  const cls = tom === 'info' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-red-200 bg-red-50 text-red-700';
  return (
    <div className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-sm ${cls}`}>
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><div>{children}</div>
    </div>
  );
}
