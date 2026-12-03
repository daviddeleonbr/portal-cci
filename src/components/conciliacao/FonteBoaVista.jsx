// Diagnosticar › aba "API Boa Vista (e-extrato)".
// Em vez de anexar planilhas, busca as vendas de cartão direto na Boa Vista
// (retorno/v9/venda) e entrega ao diagnóstico no mesmo formato dos arquivos.
// Também traz as ferramentas para configurar e testar: credenciais (só
// escrita — ficam no servidor), código da loja por empresa, teste de conexão e
// consulta livre dos outros serviços do manual (pagamento, ajuste…).
import { useState, useEffect, useCallback } from 'react';
import {
  KeyRound, Loader2, CheckCircle2, XCircle, PlugZap, Save, Trash2, CloudDownload,
  ChevronRight, FlaskConical, AlertCircle,
} from 'lucide-react';
import * as boaVista from '../../services/boaVistaEextratoService';
import { vendasParaTransacoes, nomeOperadora, nomeBandeira, modalidadeDoProduto } from '../../utils/boaVistaEextrato';
import { formatCurrency } from '../../utils/format';

const inputCls = 'w-full h-9 rounded-lg border border-gray-200 px-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100';
const labelCls = 'block text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1';

function fmtDataHora(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}
function fmtData(s) { const [y, m, d] = String(s || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${y}` : (s || ''); }

export default function FonteBoaVista({ rede, empresa, dataDe, dataAte, norm, onTransacoes }) {
  const [config, setConfig] = useState(null);
  const [carregandoCfg, setCarregandoCfg] = useState(false);
  const [erro, setErro] = useState(null);
  const [aviso, setAviso] = useState(null);

  // Formulário (chaves só de escrita: em branco = mantém).
  const [chaveAcesso, setChaveAcesso] = useState('');
  const [chaveSecreta, setChaveSecreta] = useState('');
  const [urlBase, setUrlBase] = useState('');
  const [codigoLoja, setCodigoLoja] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [cfgAberta, setCfgAberta] = useState(false);

  const [dataTeste, setDataTeste] = useState('');
  const [testando, setTestando] = useState(false);
  const [teste, setTeste] = useState(null);

  const [buscando, setBuscando] = useState(false);
  const [busca, setBusca] = useState(null); // { itens, conv, totalPaginas, truncado }

  const carregarConfig = useCallback(async () => {
    if (!rede) { setConfig(null); return; }
    setCarregandoCfg(true); setErro(null);
    try {
      const c = await boaVista.buscarConfig(rede);
      setConfig(c);
      setUrlBase(c?.url_base || '');
      setCfgAberta(!c?.tem_credencial);
    } catch (e) { setErro(e.message); }
    finally { setCarregandoCfg(false); }
  }, [rede]);

  useEffect(() => { carregarConfig(); setTeste(null); }, [carregarConfig]);
  useEffect(() => { setCodigoLoja((empresa && config?.lojas?.[empresa.id]) || ''); }, [empresa, config]);

  // Mudou rede/empresa/período: a busca anterior não vale mais.
  useEffect(() => { setBusca(null); onTransacoes(null); }, [rede, empresa, dataDe, dataAte, onTransacoes]);

  const salvar = async () => {
    setSalvando(true); setErro(null); setAviso(null);
    try {
      const lojas = { ...(config?.lojas || {}) };
      if (empresa) { if (codigoLoja.trim()) lojas[empresa.id] = codigoLoja.trim(); else delete lojas[empresa.id]; }
      await boaVista.salvarConfig(rede, { chaveAcesso, chaveSecreta, urlBase, lojas });
      setChaveAcesso(''); setChaveSecreta('');
      await carregarConfig();
      setAviso('Configuração salva.');
    } catch (e) { setErro(e.message); }
    finally { setSalvando(false); }
  };

  const excluir = async () => {
    if (!confirm('Excluir a configuração da Boa Vista desta rede (credenciais e códigos de loja)?')) return;
    setSalvando(true); setErro(null);
    try { await boaVista.excluirConfig(rede); await carregarConfig(); setAviso('Configuração excluída.'); }
    catch (e) { setErro(e.message); }
    finally { setSalvando(false); }
  };

  const testar = async () => {
    setTestando(true); setErro(null); setTeste(null);
    try { setTeste(await boaVista.testarConexao(rede, dataTeste || undefined)); await carregarConfig(); }
    catch (e) { setErro(e.message); }
    finally { setTestando(false); }
  };

  const buscarVendas = async () => {
    setBuscando(true); setErro(null); setBusca(null); onTransacoes(null);
    try {
      const r = await boaVista.consultar(rede, {
        servico: 'venda', dataDe, dataAte,
        codigoLoja: (empresa && config?.lojas?.[empresa.id]) || undefined,
      });
      const conv = vendasParaTransacoes(r.itens, norm);
      setBusca({ itens: r.itens || [], conv, totalPaginas: r.totalPaginas, truncado: r.truncado });
      onTransacoes({ lista: conv.lista, total: conv.total, ignoradas: conv.ignoradas, porArquivo: {}, cobertos: conv.cobertos });
    } catch (e) { setErro(e.message); }
    finally { setBuscando(false); }
  };

  if (!rede) {
    return <p className="text-[12px] text-gray-500">Selecione a rede para configurar e buscar as vendas na Boa Vista.</p>;
  }
  if (carregandoCfg && !config) return <div className="flex items-center gap-2 text-xs text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Carregando configuração…</div>;

  const temCred = !!config?.tem_credencial;
  const lojaEmpresa = empresa ? config?.lojas?.[empresa.id] : null;
  const resumoAdq = busca ? Object.entries(busca.conv.lista.reduce((acc, t) => {
    const k = t.adquirente || '(sem operadora)';
    acc[k] = acc[k] || { qtd: 0, total: 0 }; acc[k].qtd++; acc[k].total += t.valor; return acc;
  }, {})).sort((a, b) => b[1].total - a[1].total) : [];

  return (
    <div className="space-y-4">
      {erro && (
        <div className="rounded-lg bg-red-50 border border-red-200 p-3 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 text-red-500 flex-shrink-0 mt-0.5" />
          <p className="text-xs text-red-700 break-all">{erro}</p>
        </div>
      )}
      {aviso && !erro && <p className="text-[11px] text-emerald-700">{aviso}</p>}

      {/* Configuração */}
      <div className="rounded-xl border border-gray-200 overflow-hidden">
        <button onClick={() => setCfgAberta(v => !v)} className="w-full flex items-center justify-between gap-3 px-4 py-2.5 bg-gray-50/60 hover:bg-gray-50 text-left">
          <span className="flex items-center gap-2">
            <ChevronRight className={`h-4 w-4 text-gray-400 transition-transform ${cfgAberta ? 'rotate-90' : ''}`} />
            <KeyRound className="h-4 w-4 text-blue-600" />
            <span className="text-[12.5px] font-semibold text-gray-800">Credenciais e lojas</span>
          </span>
          <span className={`text-[11px] font-medium ${temCred ? 'text-emerald-600' : 'text-amber-600'}`}>
            {temCred ? 'Credenciais configuradas' : 'Sem credenciais'}
            {config?.ultimo_teste_em && <span className="text-gray-400 font-normal"> · último teste {fmtDataHora(config.ultimo_teste_em)} {config.ultimo_teste_ok ? '✓' : '✗'}</span>}
          </span>
        </button>
        {cfgAberta && (
          <div className="p-4 space-y-4 border-t border-gray-100">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Chave de acesso (chaveAcesso)</label>
                <input type="password" autoComplete="new-password" value={chaveAcesso} onChange={e => setChaveAcesso(e.target.value)}
                  placeholder={temCred ? 'Configurada — em branco mantém a atual' : 'Informe a chave de acesso'} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Chave secreta (chaveSecreta)</label>
                <input type="password" autoComplete="new-password" value={chaveSecreta} onChange={e => setChaveSecreta(e.target.value)}
                  placeholder={temCred ? 'Configurada — em branco mantém a atual' : 'Informe a chave secreta'} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>URL base</label>
                <input value={urlBase} onChange={e => setUrlBase(e.target.value)} placeholder="https://integracao.eextrato.com.br/conciliador/rest" className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Código da loja no e-extrato {empresa ? `— ${empresa.nome}` : ''}</label>
                <input value={codigoLoja} onChange={e => setCodigoLoja(e.target.value)} disabled={!empresa}
                  placeholder={empresa ? 'Opcional — filtra a empresa (codigoLoja)' : 'Selecione a empresa'} className={`${inputCls} disabled:bg-gray-50`} />
              </div>
            </div>
            <p className="text-[11px] text-gray-500">
              As chaves ficam guardadas no servidor e nunca voltam para a tela. Sem código de loja, a consulta traz todas as lojas da conta
              Boa Vista — use quando a conta tiver uma empresa só.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={salvar} disabled={salvando || (!temCred && (!chaveAcesso.trim() || !chaveSecreta.trim()))}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                {salvando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Salvar
              </button>
              {config && (
                <button onClick={excluir} disabled={salvando}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50">
                  <Trash2 className="h-3.5 w-3.5" /> Excluir
                </button>
              )}
              <span className="mx-1 h-5 w-px bg-gray-200" />
              <input type="date" value={dataTeste} onChange={e => setDataTeste(e.target.value)} title="Dia do teste (padrão: ontem)"
                className="h-8 rounded-lg border border-gray-200 px-2 text-xs" />
              <button onClick={testar} disabled={!temCred || testando}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                {testando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />} Testar conexão
              </button>
            </div>
            {(teste || config?.ultimo_teste_msg) && (
              <div className={`rounded-lg border p-3 text-xs ${(teste ? teste.ok : config.ultimo_teste_ok) ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
                <div className="flex items-start gap-2">
                  {(teste ? teste.ok : config.ultimo_teste_ok) ? <CheckCircle2 className="h-4 w-4 flex-shrink-0" /> : <XCircle className="h-4 w-4 flex-shrink-0" />}
                  <span className="break-all">{teste ? teste.mensagem : config.ultimo_teste_msg}</span>
                </div>
                {teste?.amostra?.length > 0 && <AmostraJson itens={teste.amostra} titulo="Amostra da resposta" />}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Busca das vendas para o diagnóstico */}
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={buscarVendas} disabled={!temCred || !empresa || !dataDe || !dataAte || buscando}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-50 disabled:cursor-not-allowed">
          {buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudDownload className="h-4 w-4" />}
          Buscar vendas na Boa Vista
        </button>
        <span className="text-[11px] text-gray-500">
          {!temCred ? 'Configure as credenciais da rede primeiro.'
            : !empresa ? 'Selecione a empresa.'
              : `Período ${fmtData(dataDe)} a ${fmtData(dataAte)} · loja ${lojaEmpresa || 'todas'}`}
        </span>
      </div>

      {busca && (
        <div className="space-y-2">
          <p className="text-[11px] text-gray-600">
            <strong className="text-gray-800">{busca.conv.lista.length} vendas</strong> · {formatCurrency(busca.conv.total)}
            {busca.conv.canceladas > 0 && <> · {busca.conv.canceladas} cancelada(s) fora</>}
            {busca.conv.ignoradas > 0 && <span className="text-amber-600"> · {busca.conv.ignoradas} sem autorização/NSU ou valor (ignoradas)</span>}
            {busca.truncado && <span className="text-amber-600"> · resultado cortado em {busca.totalPaginas} páginas — reduza o período</span>}
          </p>
          {resumoAdq.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {resumoAdq.map(([a, r]) => (
                <span key={a} className="rounded-lg bg-gray-50 border border-gray-200 px-2.5 py-1 text-[11px] text-gray-700">
                  <strong>{a}</strong> · {r.qtd} · {formatCurrency(r.total)}
                </span>
              ))}
            </div>
          )}
          <PreviaVendas itens={busca.itens} />
        </div>
      )}

      <ConsultaLivre rede={rede} temCred={temCred} dataDe={dataDe} dataAte={dataAte}
        codigoLoja={lojaEmpresa} />
    </div>
  );
}

function PreviaVendas({ itens }) {
  const [aberto, setAberto] = useState(false);
  if (!itens.length) return <p className="text-[11px] text-gray-500">Nenhuma venda retornada no período.</p>;
  const mostrar = itens.slice(0, 200);
  return (
    <div className="rounded-xl border border-gray-200 overflow-hidden">
      <button onClick={() => setAberto(v => !v)} className="w-full flex items-center gap-2 px-4 py-2 bg-gray-50/60 hover:bg-gray-50 text-left">
        <ChevronRight className={`h-4 w-4 text-gray-400 transition-transform ${aberto ? 'rotate-90' : ''}`} />
        <span className="text-[12px] font-semibold text-gray-700">Vendas retornadas</span>
        <span className="text-[11px] text-gray-400">({itens.length}{itens.length > mostrar.length ? `, mostrando ${mostrar.length}` : ''})</span>
      </button>
      {aberto && (
        <div className="overflow-x-auto max-h-96">
          <table className="min-w-full text-[11.5px]">
            <thead className="bg-gray-50 sticky top-0">
              <tr className="text-left text-gray-500">
                {['Data', 'Hora', 'Operadora', 'Bandeira', 'Produto', 'Plano', 'Autorização', 'NSU', 'Loja', 'Conciliação', 'Valor'].map(h => (
                  <th key={h} className="px-3 py-1.5 font-semibold whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {mostrar.map((v, i) => (
                <tr key={i} className="hover:bg-gray-50/60">
                  <td className="px-3 py-1 whitespace-nowrap">{fmtData(v.dataVenda)}</td>
                  <td className="px-3 py-1">{v.horaVenda || ''}</td>
                  <td className="px-3 py-1 whitespace-nowrap">{nomeOperadora(v.rede)}</td>
                  <td className="px-3 py-1 whitespace-nowrap">{nomeBandeira(v.bandeira)}</td>
                  <td className="px-3 py-1">{modalidadeDoProduto(v.produto)}</td>
                  <td className="px-3 py-1">{v.plano}</td>
                  <td className="px-3 py-1 font-mono">{v.autorizacao}</td>
                  <td className="px-3 py-1 font-mono">{v.nsu}</td>
                  <td className="px-3 py-1">{v.codigoLojaErp}</td>
                  <td className="px-3 py-1">{Number(v.statusConciliacao) === 1 ? 'Conciliada' : Number(v.statusConciliacao) === 2 ? 'Não conciliada' : ''}</td>
                  <td className="px-3 py-1 text-right tabular-nums">{formatCurrency(Number(v.valorVenda) || 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AmostraJson({ itens, titulo }) {
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-[11px] font-medium">{titulo} ({itens.length})</summary>
      <pre className="mt-1 max-h-72 overflow-auto rounded bg-white/70 border border-gray-200 p-2 text-[10.5px] text-gray-700">{JSON.stringify(itens, null, 2)}</pre>
    </details>
  );
}

// Consulta livre: qualquer serviço de retorno do manual, para testar e ver o
// formato real da resposta (pagamentos, ajustes/tarifas, recebíveis…).
const SERVICOS = [
  { v: 'venda', rot: 'Vendas (retorno/v9/venda)' },
  { v: 'vendaDetalhada', rot: 'Vendas por parcela (vendaDetalhada)' },
  { v: 'pagamento', rot: 'Pagamentos' },
  { v: 'ajuste', rot: 'Ajustes e tarifas' },
  { v: 'recebivel', rot: 'Unidades recebíveis' },
];

function ConsultaLivre({ rede, temCred, dataDe, dataAte, codigoLoja }) {
  const [aberto, setAberto] = useState(false);
  const [servico, setServico] = useState('pagamento');
  const [tipoData, setTipoData] = useState('pagamento');
  const [rodando, setRodando] = useState(false);
  const [res, setRes] = useState(null);
  const [erro, setErro] = useState(null);

  const rodar = async () => {
    setRodando(true); setErro(null); setRes(null);
    try { setRes(await boaVista.consultar(rede, { servico, dataDe, dataAte, tipoData, codigoLoja: codigoLoja || undefined, maxPaginas: 20 })); }
    catch (e) { setErro(e.message); }
    finally { setRodando(false); }
  };

  return (
    <div className="rounded-xl border border-dashed border-gray-300 overflow-hidden">
      <button onClick={() => setAberto(v => !v)} className="w-full flex items-center gap-2 px-4 py-2 hover:bg-gray-50 text-left">
        <ChevronRight className={`h-4 w-4 text-gray-400 transition-transform ${aberto ? 'rotate-90' : ''}`} />
        <FlaskConical className="h-4 w-4 text-gray-500" />
        <span className="text-[12px] font-semibold text-gray-700">Consulta livre (teste dos serviços da API)</span>
      </button>
      {aberto && (
        <div className="p-4 space-y-3 border-t border-gray-100">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-72">
              <label className={labelCls}>Serviço</label>
              <select value={servico} onChange={e => setServico(e.target.value)} className={inputCls}>
                {SERVICOS.map(s => <option key={s.v} value={s.v}>{s.rot}</option>)}
              </select>
            </div>
            <div className="w-48">
              <label className={labelCls}>Período por</label>
              <select value={servico === 'recebivel' ? 'pagamento' : tipoData} onChange={e => setTipoData(e.target.value)}
                disabled={servico === 'recebivel'} className={inputCls}>
                <option value="venda">Data da venda</option>
                <option value="pagamento">Data do pagamento</option>
              </select>
            </div>
            <button onClick={rodar} disabled={!temCred || rodando || !dataDe || !dataAte}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
              {rodando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CloudDownload className="h-3.5 w-3.5" />} Consultar
            </button>
          </div>
          {!temCred
            ? <p className="text-[11px] text-amber-600">Para consultar, salve antes a chave de acesso e a chave secreta desta rede em “Credenciais e lojas”.</p>
            : <p className="text-[11px] text-gray-500">Usa o período e a loja acima. Limite de 20 páginas por consulta de teste.</p>}
          {erro && <p className="text-xs text-red-600 break-all">{erro}</p>}
          {res && (
            <div className="text-xs text-gray-700">
              <p>{res.itens.length} registro(s) · {res.paginasLidas} de {res.totalPaginas} página(s){res.truncado ? ' (cortado)' : ''}</p>
              {res.itens.length > 0 && <AmostraJson itens={res.itens.slice(0, 50)} titulo="Registros (até 50)" />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
