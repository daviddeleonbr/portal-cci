// Ferramentas › Stone Conciliação — SÓ admin N3 (em preparação: parceria com a Stone
// em andamento). A CCI como "parceira conciliadora": pede o consentimento do lojista
// (por CNPJ), recebe as credenciais pelo webhook e baixa o extrato diário (vendas,
// cancelamentos, liquidações, pagamentos). As vendas baixadas entram no
// BPO › Conciliação de caixas › Diagnosticar com um clique (sem arquivo).
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Copy, Download, FileUp, KeyRound, Loader2, Plus, RefreshCw, Send, Settings, Store, Trash2, X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import PageHeader from '../components/ui/PageHeader';
import InputData from '../components/ui/InputData';
import * as clientesService from '../services/clientesService';
import * as stone from '../services/stoneConciliacaoService';
import {
  STATUS_CONSENTIMENTO, POI_TYPES, soDigitos, formatarDocumento, cnpjValido, podeBaixar, dataHoraCurta, resumoTransacoes,
} from '../utils/stoneConciliacao';
import { formatCurrency } from '../utils/format';
import { isoDataBR } from '../utils/dataBR';

const rot = 'mb-1 block text-[10px] font-semibold uppercase tracking-wider text-gray-500';
const inp = 'h-10 w-full rounded-lg border border-gray-200/80 bg-white/80 px-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100';
const btn = 'inline-flex h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-semibold shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const btnAzul = `${btn} bg-blue-600 text-white hover:bg-blue-700`;
const btnBranco = `${btn} border border-gray-200 bg-white text-gray-700 hover:bg-gray-50`;
const COR = {
  amber: 'bg-amber-50 text-amber-800 ring-amber-200', green: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  red: 'bg-red-50 text-red-700 ring-red-200', gray: 'bg-gray-50 text-gray-600 ring-gray-200',
};
const fmtDia = (iso) => { const [y, m, d] = String(iso || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${y}` : ''; };
const ontem = () => { const d = new Date(); d.setDate(d.getDate() - 1); return isoDataBR(d); };
const inicioMes = () => { const d = new Date(); d.setDate(d.getDate() - 1); return isoDataBR(new Date(d.getFullYear(), d.getMonth(), 1)); };

const ABAS = [
  { k: 'estabelecimentos', rot: 'Estabelecimentos', icon: Store },
  { k: 'arquivos', rot: 'Arquivos e vendas', icon: Download },
  { k: 'config', rot: 'Configuração', icon: Settings },
];

export default function AdminStoneConciliacao() {
  const [aba, setAba] = useState('estabelecimentos');
  const [status, setStatus] = useState(null);
  const [estabs, setEstabs] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(null);
  const [msg, setMsg] = useState(null);

  const recarregar = useCallback(async () => {
    setErro(null);
    try {
      const [st, es] = await Promise.all([stone.buscarStatus(), stone.listarEstabelecimentos()]);
      setStatus(st); setEstabs(es);
    } catch (e) { setErro(e.message); }
  }, []);

  useEffect(() => {
    (async () => {
      setCarregando(true);
      const [, cs] = await Promise.all([recarregar(), clientesService.listarClientes().catch(() => [])]);
      setClientes((cs || []).filter(c => c.status === 'ativo').sort((a, b) => (a.nome || '').localeCompare(b.nome || '')));
      setCarregando(false);
    })();
  }, [recarregar]);

  const configurado = !!(status?.config?.client_id && status?.config?.tem_client_secret);
  const nomeCliente = useMemo(() => new Map(clientes.map(c => [c.id, c.nome])), [clientes]);

  return (
    <div className="space-y-4">
      <PageHeader title="Stone Conciliação"
        description="Parceria conciliadora Stone: consentimento do lojista, download diário das vendas e uso direto na conciliação de cartões" />

      <div className="flex flex-wrap items-center gap-2">
        {ABAS.map(a => (
          <button key={a.k} type="button" onClick={() => setAba(a.k)}
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${aba === a.k ? 'bg-blue-600 text-white shadow-sm' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'}`}>
            <a.icon className="h-4 w-4" /> {a.rot}
          </button>
        ))}
        <span className="ml-auto rounded-full bg-amber-50 px-3 py-1 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">Em preparação · visível só para admin N3</span>
      </div>

      {erro && <Aviso tipo="erro" onFechar={() => setErro(null)}>{erro}</Aviso>}
      {msg && <Aviso tipo="ok" onFechar={() => setMsg(null)}>{msg}</Aviso>}

      {carregando ? (
        <div className="flex items-center justify-center gap-3 rounded-2xl border border-gray-100 bg-white p-12 text-sm text-gray-500">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" /> Carregando…
        </div>
      ) : (
        <>
          {!configurado && aba !== 'config' && (
            <Aviso tipo="atencao">
              Configure primeiro o <strong>Client ID</strong> e o <strong>Client Secret</strong> que a Stone enviar para a parceria (aba Configuração).
            </Aviso>
          )}
          {aba === 'estabelecimentos' && (
            <AbaEstabelecimentos estabs={estabs} clientes={clientes} nomeCliente={nomeCliente} configurado={configurado}
              onMudou={recarregar} setErro={setErro} setMsg={setMsg} />
          )}
          {aba === 'arquivos' && (
            <AbaArquivos estabs={estabs} nomeCliente={nomeCliente} onMudou={recarregar} setErro={setErro} setMsg={setMsg} />
          )}
          {aba === 'config' && <AbaConfig status={status} onMudou={recarregar} setErro={setErro} setMsg={setMsg} />}
        </>
      )}
    </div>
  );
}

// ─── Estabelecimentos ──────────────────────────────────────────────
function AbaEstabelecimentos({ estabs, clientes, nomeCliente, configurado, onMudou, setErro, setMsg }) {
  const [novoAberto, setNovoAberto] = useState(false);
  const [editando, setEditando] = useState(null);
  const [ocupado, setOcupado] = useState(null);

  const acao = async (id, fn, ok) => {
    setOcupado(id); setErro(null);
    try { await fn(); if (ok) setMsg(ok); await onMudou(); }
    catch (e) { setErro(e.message); }
    finally { setOcupado(null); }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-gray-500 max-w-3xl">
          Um consentimento vale para o <strong>CNPJ</strong> inteiro (todos os StoneCodes dele). A Stone manda e-mail ao lojista
          (remetente no_reply@stone.com.br, assunto “Conciliação Stone - Solicitação de acesso…”); quando ele aprova, as credenciais chegam
          sozinhas e o status vira <strong>Aprovado</strong>.
        </p>
        <button type="button" className={btnAzul} disabled={!configurado} onClick={() => setNovoAberto(true)}>
          <Plus className="h-4 w-4" /> Pedir consentimento
        </button>
      </div>

      {novoAberto && (
        <FormConsentimento clientes={clientes} onCancelar={() => setNovoAberto(false)}
          onEnviar={(dados) => acao('novo', async () => { await stone.solicitarConsentimento(dados); setNovoAberto(false); },
            'Pedido enviado. A Stone mandou e-mail ao lojista para aprovar.')} enviando={ocupado === 'novo'} />
      )}

      {estabs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center text-sm text-gray-500">
          Nenhum estabelecimento ainda. Peça o consentimento do primeiro lojista.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-gray-200/60 bg-white shadow-sm">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500">
              <tr>
                <th className="px-3 py-2 text-left">Estabelecimento</th>
                <th className="px-3 py-2 text-left">CNPJ</th>
                <th className="px-3 py-2 text-left">StoneCodes</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-left">Último download</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {estabs.map(e => {
                const st = STATUS_CONSENTIMENTO[e.status] || { rot: e.status, cor: 'gray' };
                return (
                  <tr key={e.id} className="align-top">
                    <td className="px-3 py-2">
                      <div className="font-medium text-gray-800">{nomeCliente.get(e.cliente_id) || e.nome || '—'}</div>
                      {!e.cliente_id && <div className="text-[11px] text-amber-700">Sem empresa do portal vinculada</div>}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-gray-700">{formatarDocumento(e.documento)}</td>
                    <td className="px-3 py-2 text-gray-700">
                      {(e.stone_codes || []).join(', ') || <span className="text-gray-400">—</span>}
                      {e.payment_profile_id && <div className="text-[11px] text-gray-500">Perfil {e.payment_profile_id} · {(e.poi_types || []).join(', ')}</div>}
                    </td>
                    <td className="px-3 py-2">
                      <span title={st.dica} className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${COR[st.cor]}`}>{st.rot}</span>
                      {e.erro && <div className="mt-1 text-[11px] text-red-600">{e.erro}</div>}
                      <div className="mt-0.5 text-[11px] text-gray-400">
                        {e.aceito_em ? `Aprovado ${fmtDia(e.aceito_em)}` : e.solicitado_em ? `Pedido ${fmtDia(e.solicitado_em)}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-gray-600">{e.ultimo_download_em ? dataHoraCurta(e.ultimo_download_em.replace('T', ' ')) : '—'}</td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        {podeBaixar(e) && (
                          <IconeBtn titulo="Testar credenciais (gera token)" ocupado={ocupado === `t${e.id}`}
                            onClick={() => acao(`t${e.id}`, () => stone.testarConexao(e.id), 'Credenciais OK: token gerado.')}><KeyRound className="h-4 w-4" /></IconeBtn>
                        )}
                        {['denied', 'revoked', 'erro', 'solicitado', 'pending'].includes(e.status) && (
                          <IconeBtn titulo="Reenviar pedido de consentimento" ocupado={ocupado === `r${e.id}`}
                            onClick={() => confirm('Reenviar o pedido de consentimento? A Stone manda um novo e-mail ao lojista.') && acao(`r${e.id}`,
                              () => stone.solicitarConsentimento({ documento: e.documento, affiliation_code: e.affiliation_code, estabelecimento_id: e.id }),
                              'Pedido reenviado.')}><Send className="h-4 w-4" /></IconeBtn>
                        )}
                        <IconeBtn titulo="Editar" onClick={() => setEditando(e)}><Settings className="h-4 w-4" /></IconeBtn>
                        <IconeBtn titulo="Excluir" ocupado={ocupado === `x${e.id}`}
                          onClick={() => confirm('Excluir este estabelecimento e todos os arquivos baixados dele?') && acao(`x${e.id}`,
                            () => stone.excluirEstabelecimento(e.id), 'Estabelecimento excluído.')}><Trash2 className="h-4 w-4 text-red-500" /></IconeBtn>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editando && (
        <ModalEditar estab={editando} clientes={clientes} onFechar={() => setEditando(null)}
          onSalvar={(dados) => acao(`e${editando.id}`, async () => { await stone.atualizarEstabelecimento(editando.id, dados); setEditando(null); }, 'Estabelecimento atualizado.')} />
      )}
    </div>
  );
}

function FormConsentimento({ clientes, onCancelar, onEnviar, enviando }) {
  const [clienteId, setClienteId] = useState('');
  const [documento, setDocumento] = useState('');
  const [stoneCode, setStoneCode] = useState('');
  const doc = soDigitos(documento);
  const docOk = doc.length === 11 || cnpjValido(doc);

  // Empresa escolhida → preenche o CNPJ; CNPJ digitado → acha a empresa.
  const escolherCliente = (id) => {
    setClienteId(id);
    const c = clientes.find(x => x.id === id);
    if (c?.cnpj) setDocumento(formatarDocumento(c.cnpj));
  };
  const digitarDoc = (v) => {
    setDocumento(v);
    const d = soDigitos(v);
    if (d.length === 14 && !clienteId) {
      const c = clientes.find(x => soDigitos(x.cnpj) === d);
      if (c) setClienteId(c.id);
    }
  };

  return (
    <div className="rounded-2xl border border-blue-100 bg-blue-50/40 p-4 space-y-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div><label className={rot}>Empresa do portal</label>
          <select value={clienteId} onChange={e => escolherCliente(e.target.value)} className={inp}>
            <option value="">— vincular depois —</option>
            {clientes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select></div>
        <div><label className={rot}>CNPJ do lojista</label>
          <input value={documento} onChange={e => digitarDoc(e.target.value)} placeholder="00.000.000/0000-00" className={inp} />
          {doc.length >= 11 && !docOk && <span className="text-[11px] text-red-600">CNPJ inválido</span>}</div>
        <div><label className={rot}>StoneCode</label>
          <input value={stoneCode} onChange={e => setStoneCode(soDigitos(e.target.value))} placeholder="Obrigatório p/ lojistas com StoneCode" className={inp} />
          <span className="text-[11px] text-gray-500">A Stone envia o e-mail ao endereço principal deste StoneCode.</span></div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className={btnBranco} onClick={onCancelar}>Cancelar</button>
        <button type="button" className={btnAzul} disabled={!docOk || enviando}
          onClick={() => onEnviar({ documento: doc, affiliation_code: stoneCode || undefined, cliente_id: clienteId || undefined,
            nome: clientes.find(c => c.id === clienteId)?.nome })}>
          {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Enviar pedido
        </button>
      </div>
    </div>
  );
}

function ModalEditar({ estab, clientes, onFechar, onSalvar }) {
  const [clienteId, setClienteId] = useState(estab.cliente_id || '');
  const [nome, setNome] = useState(estab.nome || '');
  const [codes, setCodes] = useState((estab.stone_codes || []).join(', '));
  const [ppid, setPpid] = useState(estab.payment_profile_id || '');
  const [pois, setPois] = useState(estab.poi_types || []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onFechar}>
      <div className="w-full max-w-lg space-y-3 rounded-2xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-800">Estabelecimento · {formatarDocumento(estab.documento)}</h3>
          <button type="button" onClick={onFechar} aria-label="Fechar"><X className="h-4 w-4 text-gray-400" /></button>
        </div>
        <div><label className={rot}>Empresa do portal</label>
          <select value={clienteId} onChange={e => setClienteId(e.target.value)} className={inp}>
            <option value="">— nenhuma —</option>
            {clientes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select></div>
        <div><label className={rot}>Nome (se não houver empresa vinculada)</label>
          <input value={nome} onChange={e => setNome(e.target.value)} className={inp} /></div>
        <div><label className={rot}>StoneCodes a baixar (separados por vírgula)</label>
          <input value={codes} onChange={e => setCodes(e.target.value)} className={inp} />
          <span className="text-[11px] text-gray-500">O consentimento cobre todos os StoneCodes do CNPJ, inclusive os criados depois.</span></div>
        <div><label className={rot}>Payment Profile ID (credenciais novas, sem StoneCode)</label>
          <input value={ppid} onChange={e => setPpid(e.target.value.trim())} className={inp} /></div>
        {ppid && (
          <div><label className={rot}>Tipos de captura</label>
            <div className="flex flex-wrap gap-2">
              {POI_TYPES.map(p => (
                <label key={p} className="inline-flex items-center gap-1 text-xs text-gray-700">
                  <input type="checkbox" checked={pois.includes(p)} onChange={e => setPois(l => (e.target.checked ? [...l, p] : l.filter(x => x !== p)))} /> {p}
                </label>
              ))}
            </div></div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className={btnBranco} onClick={onFechar}>Cancelar</button>
          <button type="button" className={btnAzul} onClick={() => onSalvar({
            cliente_id: clienteId || null, nome, stone_codes: codes.split(/[,;\s]+/).map(soDigitos).filter(Boolean),
            payment_profile_id: ppid || null, poi_types: ppid ? pois : [],
          })}>Salvar</button>
        </div>
      </div>
    </div>
  );
}

// ─── Arquivos e vendas ─────────────────────────────────────────────
function AbaArquivos({ estabs, nomeCliente, onMudou, setErro, setMsg }) {
  const [estabId, setEstabId] = useState(() => estabs.find(podeBaixar)?.id || estabs[0]?.id || '');
  const [de, setDe] = useState(inicioMes());
  const [ate, setAte] = useState(ontem());
  const [arquivos, setArquivos] = useState([]);
  const [vendas, setVendas] = useState(null);
  const [progresso, setProgresso] = useState(null);
  const [baixando, setBaixando] = useState(false);
  const [importando, setImportando] = useState(false);
  const estab = estabs.find(e => e.id === estabId);

  const carregar = useCallback(async () => {
    if (!estabId) { setArquivos([]); setVendas(null); return; }
    try {
      const [arqs, txs] = await Promise.all([
        stone.listarArquivos({ estabelecimentoId: estabId, dataInicial: de, dataFinal: ate }),
        stone.listarTransacoes({ estabelecimentoIds: [estabId], dataInicial: de, dataFinal: ate }),
      ]);
      setArquivos(arqs); setVendas(txs);
    } catch (e) { setErro(e.message); }
  }, [estabId, de, ate, setErro]);

  useEffect(() => { carregar(); }, [carregar]);

  const baixar = async (forcar) => {
    setBaixando(true); setErro(null); setProgresso(null);
    try {
      const r = await stone.baixarPeriodo(estabId, { dataInicial: de, dataFinal: ate, forcar }, setProgresso);
      const partes = [`${r.baixados} arquivo(s) baixado(s)`, `${r.pulados} já existiam`];
      if (r.erros.length) partes.push(`${r.erros.length} com erro`);
      setMsg(`${partes.join(' · ')}.${r.aviso ? ` ${r.aviso}` : ''}${r.interrompido ? ` Interrompido: ${r.interrompido}` : ''}`);
      await Promise.all([carregar(), onMudou()]);
    } catch (e) { setErro(e.message); }
    finally { setBaixando(false); }
  };

  const importar = async (files) => {
    setImportando(true); setErro(null);
    try {
      const ok = [];
      for (const f of [...(files || [])]) {
        const r = await stone.importarArquivo(f, estabId);
        ok.push(`${fmtDia(r.data)} (${r.capturas} vendas)`);
      }
      if (ok.length) setMsg(`Importado(s): ${ok.join(', ')}.`);
      await carregar();
    } catch (e) { setErro(e.message); }
    finally { setImportando(false); }
  };

  const resumo = useMemo(() => resumoTransacoes(vendas || []), [vendas]);

  const exportar = () => {
    const linhas = (vendas || []).map(t => ({
      'Data/hora': t.data_captura, StoneCode: t.identificador, NSU: t.acquirer_transaction_key, Autorização: t.autorizacao,
      Bandeira: t.bandeira, Modalidade: t.modalidade, Parcelamento: t.parcelamento, Parcelas: t.parcelas,
      'Valor bruto': Number(t.valor_capturado) || 0, Taxa: Number(t.valor_taxa) || 0, 'Valor líquido': Number(t.valor_liquido) || 0,
      Cancelada: t.cancelada ? 'Sim' : '', 'Valor cancelado': Number(t.valor_cancelado) || 0, Cartão: t.cartao, Captura: t.poi_type,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(linhas), 'Vendas Stone');
    XLSX.writeFile(wb, `stone-vendas-${soDigitos(estab?.documento)}-${de}-a-${ate}.xlsx`);
  };

  if (!estabs.length) {
    return <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center text-sm text-gray-500">Cadastre um estabelecimento primeiro.</div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200/60 bg-white p-3 shadow-sm">
        <div className="min-w-[16rem] flex-1"><label className={rot}>Estabelecimento</label>
          <select value={estabId} onChange={e => setEstabId(e.target.value)} className={inp}>
            {estabs.map(e => <option key={e.id} value={e.id}>{nomeCliente.get(e.cliente_id) || e.nome || formatarDocumento(e.documento)} · {(STATUS_CONSENTIMENTO[e.status] || {}).rot || e.status}</option>)}
          </select></div>
        <div className="w-[9.5rem]"><label className={rot}>De</label>
          <InputData value={de} onChange={e => { setDe(e.target.value); if (e.target.value > ate) setAte(e.target.value); }} className={inp} /></div>
        <div className="w-[9.5rem]"><label className={rot}>Até</label>
          <InputData value={ate} onChange={e => setAte(e.target.value)} className={inp} /></div>
        <button type="button" className={btnAzul} disabled={!podeBaixar(estab) || baixando} onClick={() => baixar(false)}
          title={podeBaixar(estab) ? 'Baixa os dias que ainda não foram baixados' : 'O lojista ainda não aprovou o consentimento'}>
          {baixando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Baixar da Stone
        </button>
        <button type="button" className={btnBranco} disabled={!podeBaixar(estab) || baixando}
          onClick={() => confirm('Baixar de novo TODOS os dias do período? A Stone limita 7 pedidos por hora para o mesmo StoneCode e dia.') && baixar(true)}>
          <RefreshCw className="h-4 w-4" /> Rebaixar
        </button>
        <label className={`${btnBranco} cursor-pointer`} title="Arquivo XML/JSON do extrato baixado do portal Stone (mesmo layout da API)">
          {importando ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} Importar XML
          <input type="file" accept=".xml,.json,text/xml,application/json" multiple className="hidden" disabled={importando}
            onChange={e => { importar(e.target.files); e.target.value = ''; }} />
        </label>
      </div>

      {baixando && progresso && (
        <p className="flex items-center gap-2 text-xs text-gray-600"><Loader2 className="h-3.5 w-3.5 animate-spin" />
          {progresso.baixados} baixado(s), {progresso.transacoes} transações… continuando.</p>
      )}

      {vendas && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Tile rotulo="Vendas no período" valor={formatCurrency(resumo.bruto)} sub={`${resumo.qtd} transações`} />
          <Tile rotulo="Líquido previsto" valor={formatCurrency(resumo.liquido)} sub={`Taxas ${formatCurrency(resumo.taxa)}`} />
          <Tile rotulo="Cancelamentos" valor={formatCurrency(resumo.valorCancelado)} sub={`${resumo.canceladas} transações`} />
          <Tile rotulo="Arquivos" valor={`${arquivos.filter(a => a.status !== 'erro').length}`} sub={`${arquivos.filter(a => a.status === 'erro').length} com erro`} />
        </div>
      )}

      {Object.keys(resumo.porBandeira).length > 0 && (
        <Painel titulo="Por bandeira e modalidade" extra={<button type="button" className={btnBranco} onClick={exportar}><Download className="h-4 w-4" /> Excel</button>}>
          <table className="min-w-full text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-gray-500"><tr>
              <th className="px-3 py-2 text-left">Bandeira · modalidade</th><th className="px-3 py-2 text-right">Qtd</th>
              <th className="px-3 py-2 text-right">Bruto</th><th className="px-3 py-2 text-right">Líquido</th><th className="px-3 py-2 text-right">Taxa efetiva</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {Object.values(resumo.porBandeira).sort((a, b) => b.bruto - a.bruto).map(g => (
                <tr key={g.chave}>
                  <td className="px-3 py-1.5 text-gray-800">{g.chave}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{g.qtd}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatCurrency(g.bruto)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatCurrency(g.liquido)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{g.bruto > 0 ? `${((1 - g.liquido / g.bruto) * 100).toFixed(2).replace('.', ',')}%` : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Painel>
      )}

      <Painel titulo="Arquivos do período">
        {arquivos.length === 0 ? <p className="px-3 py-4 text-sm text-gray-500">Nenhum arquivo neste período.</p> : (
          <table className="min-w-full text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-gray-500"><tr>
              <th className="px-3 py-2 text-left">Dia</th><th className="px-3 py-2 text-left">StoneCode</th><th className="px-3 py-2 text-left">Situação</th>
              <th className="px-3 py-2 text-right">Vendas</th><th className="px-3 py-2 text-right">Bruto</th><th className="px-3 py-2 text-right">Pago no dia</th><th className="px-3 py-2 text-left">Origem</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {arquivos.map(a => (
                <tr key={a.id}>
                  <td className="px-3 py-1.5 tabular-nums">{fmtDia(a.data_referencia)}</td>
                  <td className="px-3 py-1.5">{a.identificador}</td>
                  <td className="px-3 py-1.5">
                    {a.status === 'erro'
                      ? <span className="text-red-600" title={a.erro}>Erro{a.http_status ? ` ${a.http_status}` : ''}: {a.erro}</span>
                      : <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />{a.status === 'vazio' ? 'Sem movimento' : 'OK'}</span>}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{a.qtd_capturas}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatCurrency(a.total_capturado)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatCurrency(a.total_pago)}</td>
                  <td className="px-3 py-1.5 text-gray-500">{a.origem === 'upload' ? 'Importado' : 'API'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Painel>

      <p className="text-[11px] text-gray-500">
        O arquivo de um dia fica disponível a partir das 05:00 do dia seguinte. Para conciliar com o caixa, use
        BPO › Conciliação de caixas › Diagnosticar e clique em <strong>Puxar vendas da Stone</strong> (precisa da empresa vinculada aqui).
      </p>
    </div>
  );
}

// ─── Configuração ──────────────────────────────────────────────────
function AbaConfig({ status, onMudou, setErro, setMsg }) {
  const cfg = status?.config || {};
  const [clientId, setClientId] = useState(cfg.client_id || '');
  const [secret, setSecret] = useState('');
  const [layout, setLayout] = useState(cfg.layout || '2.2');
  const [salvando, setSalvando] = useState(false);

  const salvar = async (extra = {}) => {
    setSalvando(true); setErro(null);
    try {
      await stone.salvarConfiguracao({ client_id: clientId, client_secret: secret || undefined, layout, ...extra });
      setSecret(''); setMsg('Configuração salva.'); await onMudou();
    } catch (e) { setErro(e.message); }
    finally { setSalvando(false); }
  };

  const copiar = async () => {
    try { await navigator.clipboard.writeText(status?.webhook_url || ''); setMsg('URL do webhook copiada.'); }
    catch { setErro('Não foi possível copiar.'); }
  };

  return (
    <div className="max-w-3xl space-y-4">
      <Painel titulo="Credenciais da parceria">
        <div className="space-y-3 p-3">
          <p className="text-xs text-gray-500">
            A Stone envia o <strong>clientId</strong> e o <strong>clientSecret</strong> após o cadastro no programa de parcerias
            (integracoes.parcerias@stone.com.br). O secret fica guardado só no servidor e nunca volta para a tela.
          </p>
          <div><label className={rot}>Client ID</label>
            <input value={clientId} onChange={e => setClientId(e.target.value.trim())} className={inp} /></div>
          <div><label className={rot}>Client Secret {cfg.tem_client_secret && <span className="normal-case text-emerald-700">· salvo (deixe vazio para manter)</span>}</label>
            <input type="password" autoComplete="new-password" value={secret} onChange={e => setSecret(e.target.value)} className={inp} /></div>
          <div><label className={rot}>Layout do arquivo</label>
            <select value={layout} onChange={e => setLayout(e.target.value)} className={inp}>
              <option value="2.2">2.2 (padrão)</option>
              <option value="2.4">2.4 (com agenda prevista e posição de carteiras)</option>
              <option value="2.5">2.5 (só credenciais novas)</option>
            </select></div>
          <div className="flex justify-end">
            <button type="button" className={btnAzul} disabled={salvando || !clientId} onClick={() => salvar()}>
              {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Salvar
            </button>
          </div>
          {cfg.ultimo_teste_em && (
            <p className={`text-[11px] ${cfg.ultimo_teste_ok ? 'text-emerald-700' : 'text-red-600'}`}>
              Último teste {dataHoraCurta(String(cfg.ultimo_teste_em).replace('T', ' '))}: {cfg.ultimo_teste_msg}
            </p>
          )}
        </div>
      </Painel>

      <Painel titulo="Webhook de consentimento">
        <div className="space-y-2 p-3">
          <p className="text-xs text-gray-500">
            Vai automaticamente em cada pedido de consentimento. É por ela que a Stone avisa aprovação, negação ou revogação e
            entrega usuário e senha. Tem um código secreto: não compartilhe.
          </p>
          {status?.webhook_url ? (
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-lg bg-gray-50 px-3 py-2 text-[11px] text-gray-700">{status.webhook_url.replace(/t=.*/, 't=••••••••')}</code>
              <IconeBtn titulo="Copiar URL completa" onClick={copiar}><Copy className="h-4 w-4" /></IconeBtn>
            </div>
          ) : <p className="text-xs text-amber-700">Salve a configuração para gerar a URL.</p>}
          {status?.webhook_url && (
            <button type="button" className={btnBranco} disabled={salvando}
              onClick={() => confirm('Gerar uma nova URL? Pedidos já enviados que ainda não foram respondidos deixam de chegar e precisarão ser reenviados.') && salvar({ gerar_webhook_token: true })}>
              <RefreshCw className="h-4 w-4" /> Gerar nova URL
            </button>
          )}
        </div>
      </Painel>
    </div>
  );
}

// ─── Peças ─────────────────────────────────────────────────────────
function Aviso({ tipo, children, onFechar }) {
  const cls = tipo === 'erro' ? 'border-red-200 bg-red-50 text-red-700' : tipo === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-900';
  const Icone = tipo === 'ok' ? CheckCircle2 : AlertTriangle;
  return (
    <div className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-sm ${cls}`}>
      <Icone className="mt-0.5 h-4 w-4 shrink-0" /><div className="flex-1">{children}</div>
      {onFechar && <button type="button" onClick={onFechar} aria-label="Fechar"><X className="h-4 w-4 opacity-60" /></button>}
    </div>
  );
}

function IconeBtn({ titulo, onClick, ocupado, children }) {
  return (
    <button type="button" title={titulo} aria-label={titulo} onClick={onClick} disabled={ocupado}
      className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-800 disabled:opacity-50">
      {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : children}
    </button>
  );
}

function Tile({ rotulo, valor, sub }) {
  return (
    <div className="rounded-2xl border border-gray-200/60 bg-white p-4 shadow-sm">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{rotulo}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums text-gray-900">{valor}</div>
      {sub && <div className="mt-0.5 text-xs text-gray-500">{sub}</div>}
    </div>
  );
}

function Painel({ titulo, extra, children }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-gray-200/60 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2">
        <h3 className="text-sm font-semibold text-gray-800">{titulo}</h3>{extra}
      </div>
      {children}
    </div>
  );
}
