// BPO · Contas a pagar — admin (CCI). Escolhe a rede (Webposto ou Autosystem),
// depois a empresa (ou "Todas as empresas da rede") e só então busca os títulos. A CCI marca o que
// já incluiu no banco do cliente; o cliente autoriza (PainelContasPagarBpo).

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, Loader2, RefreshCw } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import SeletorRedeBPO from '../components/ui/SeletorRedeBPO';
import SeletorEmpresaBPO from '../components/ui/SeletorEmpresaBPO';
import FiltrosFlutuantes from '../components/ui/FiltrosFlutuantes';
import PainelContasPagarBpo from '../components/bpo/PainelContasPagarBpo';
import * as clientesService from '../services/clientesService';
import * as mapService from '../services/mapeamentoService';
import * as autosystemService from '../services/autosystemService';
import * as qualityApi from '../services/qualityApiService';
import { useAdminSession } from '../hooks/useAuth';

export default function BpoContasPagar() {
  const sessao = useAdminSession();
  const [clientes, setClientes] = useState([]);
  const [chaves, setChaves] = useState([]);
  const [redesAS, setRedesAS] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(null);
  const [redeSel, setRedeSel] = useState(null);
  // '' = ainda não escolheu (não busca nada) · 'todas' = rede inteira · id da empresa
  const [empresaSel, setEmpresaSel] = useState('');
  const empresaAoTrocarRede = useRef(''); // link do lembrete (?rede=…&aba=recorrentes) abre em "Todas"
  const [recarga, setRecarga] = useState(0);
  // Vindo do lembrete do cabeçalho: ?rede=webposto:<id>|autosystem:<id>&aba=recorrentes
  const [params, setParams] = useSearchParams();
  const abaUrl = params.get('aba') || null;
  const redeUrl = params.get('rede');

  useEffect(() => {
    (async () => {
      try {
        const [lista, chs, ras] = await Promise.all([
          clientesService.listarClientes(),
          mapService.listarChavesApi(),
          autosystemService.listarRedes().catch(() => []),
        ]);
        const validos = (lista || []).filter(c =>
          (c.usa_webposto && c.chave_api_id && c.empresa_codigo) || (c.as_rede_id && c.empresa_codigo != null && c.empresa_codigo !== ''));
        setClientes(validos);
        const idsWp = new Set(validos.filter(c => c.chave_api_id).map(c => c.chave_api_id));
        setChaves((chs || []).filter(ch => ch.ativo !== false && idsWp.has(ch.id)));
        const idsAs = new Set(validos.filter(c => c.as_rede_id).map(c => c.as_rede_id));
        setRedesAS((ras || []).filter(r => idsAs.has(r.id)));
      } catch (e) { setErro(e.message); }
      finally { setCarregando(false); }
    })();
  }, []);

  useEffect(() => {
    if (carregando || !redeUrl) return;
    const [tipo, id] = redeUrl.split(':');
    const existe = tipo === 'webposto' ? chaves.some(c => c.id === id) : redesAS.some(r => r.id === id);
    if (existe && (redeSel?.tipo !== tipo || redeSel?.id !== id)) { empresaAoTrocarRede.current = 'todas'; setRedeSel({ tipo, id }); }
    // a rede fica escolhida; tira só o ?rede (a aba continua valendo p/ o painel)
    const n = new URLSearchParams(params); n.delete('rede'); setParams(n, { replace: true });
  }, [carregando, redeUrl, chaves, redesAS]); // eslint-disable-line react-hooks/exhaustive-deps

  const contagensPorRede = useMemo(() => {
    const m = new Map();
    clientes.forEach(c => { const k = c.chave_api_id || c.as_rede_id; if (k) m.set(k, (m.get(k) || 0) + 1); });
    return m;
  }, [clientes]);

  const empresas = useMemo(() => {
    if (!redeSel) return [];
    return clientes
      .filter(c => (redeSel.tipo === 'webposto' ? c.chave_api_id === redeSel.id : c.as_rede_id === redeSel.id && !c.chave_api_id))
      .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
  }, [clientes, redeSel]);

  // Trocar de rede zera a empresa; rede com uma empresa só já vem escolhida
  useEffect(() => { setEmpresaSel(empresaAoTrocarRede.current); empresaAoTrocarRede.current = ''; }, [redeSel]);
  const empresaEfetiva = empresas.length === 1 ? empresas[0].id : empresaSel;
  const empresasPainel = useMemo(() => (empresaEfetiva === 'todas' ? empresas : empresas.filter(e => e.id === empresaEfetiva)),
    [empresas, empresaEfetiva]);

  return (
    <div>
      <PageHeader title="Contas a Pagar" description="Agenda de pagamentos do cliente: o que vence hoje, o que vem pela frente e o que já foi incluído no banco para autorização" />

      <FiltrosFlutuantes className="mb-4" ativos={(redeSel ? 1 : 0) + (redeSel && empresaEfetiva ? 1 : 0)}>
      <div className="rounded-xl border border-gray-200/60 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 lg:max-w-xl">
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-gray-500">Rede</label>
            <SeletorRedeBPO chavesApi={chaves} redesAutosystem={redesAS} contagensPorRede={contagensPorRede}
              value={redeSel} onChange={setRedeSel} disabled={carregando} />
          </div>
          <div className="min-w-0 sm:w-72 lg:w-80">
            <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-gray-500">Empresa</span>
            <SeletorEmpresaBPO empresas={empresas} value={empresaEfetiva} onChange={setEmpresaSel}
              disabled={!redeSel || empresas.length <= 1} destaque={!!redeSel && !empresaEfetiva && empresas.length > 1}
              placeholder={redeSel ? 'Escolha a empresa' : 'Escolha a rede primeiro'} />
          </div>
          {carregando && <Loader2 className="h-4 w-4 animate-spin self-center text-gray-500" aria-hidden="true" />}
          {/* Atualizar fica junto dos filtros (recarrega os títulos) */}
          {redeSel && empresaEfetiva && (
            <button type="button" onClick={() => { qualityApi.limparCacheTransacional(); setRecarga(n => n + 1); }}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 sm:ml-auto">
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> Atualizar
            </button>
          )}
        </div>
        {erro && <p className="mt-2 text-xs text-red-600">{erro}</p>}
      </div>
      </FiltrosFlutuantes>

      {redeSel && empresasPainel.length > 0 ? (
        <PainelContasPagarBpo key={`${redeSel.tipo}:${redeSel.id}:${empresaEfetiva}`} tipo={redeSel.tipo} empresas={empresasPainel}
          redeId={redeSel.tipo === 'autosystem' ? redeSel.id : null} ehAdmin usuarioNome={sessao?.usuario?.nome || ''} recarga={recarga}
          abaInicial={abaUrl} />
      ) : (
        <div className="rounded-2xl border border-gray-200/60 bg-white px-6 py-16 text-center shadow-sm">
          <span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-700 text-white">
            <CalendarDays className="h-7 w-7" aria-hidden="true" />
          </span>
          <p className="text-sm font-semibold text-gray-900">{!redeSel ? 'Selecione a rede' : !empresas.length ? 'Esta rede não tem empresas vinculadas ao sistema.' : 'Selecione a empresa'}</p>
          <p className="mt-1 text-xs text-gray-600">Os títulos em aberto vêm do sistema do cliente (Webposto ou Autosystem).</p>
        </div>
      )}
    </div>
  );
}
