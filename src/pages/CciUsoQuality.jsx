// Admin: uso da API Quality pelo Portal CCI — consultas, recusas e IPs de saída
// por rede (migration 284, DECISIONS D49).
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Ban, Globe, Loader2, RefreshCw, Send } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import GraficoUsoQuality from '../components/configuracoes/GraficoUsoQuality';
import { REPASSADORES } from '../../supabase/functions/_shared/qualityDestinos.js';
import { listarModosQuality } from '../services/qualityModoService';
import { relatorioUsoQuality } from '../services/qualityUsoService';

const LIMITE_IPS = 5; // regra da Quality: IPs diferentes por chave a cada 5 min
const PERIODOS = [
  { horas: 1, rotulo: 'Última hora' },
  { horas: 24, rotulo: '24 horas' },
  { horas: 24 * 7, rotulo: '7 dias' },
  { horas: 24 * 30, rotulo: '30 dias' },
];
const ORIGENS = {
  'portal-cliente': 'Telas do cliente',
  'portal-cci': 'Telas da CCI',
  'webposto-sync-vendas': 'Sincronização de vendas',
  'nf-manifestacao-sync': 'Sincronização de notas',
  'cartoes-sync-liquidados': 'Sincronização de cartões',
  'nf-xml': 'Conferência do XML',
  'nf-usuario-lancamento': 'Quem lançou a nota',
  'bpo-titulos-cci': 'Títulos da cobrança BPO',
};
const FONTES = {
  fixo: { rotulo: 'Repassador', classe: 'bg-emerald-50 text-emerald-700', dica: 'IP fixo do repassador.' },
  medido: { rotulo: 'Medido', classe: 'bg-blue-50 text-blue-700', dica: 'IP de saída da função que fez a consulta.' },
  recusado: { rotulo: 'Recusado', classe: 'bg-red-50 text-red-700', dica: 'IP citado pela Quality ao recusar a consulta.' },
  amostra: { rotulo: 'Amostra', classe: 'bg-gray-100 text-gray-600', dica: 'IP de saída do site visto numa sondagem, sem contagem de consultas.' },
};
const nomeOrigem = (o) => ORIGENS[o] || o;
const nomeCaminho = (c) => REPASSADORES.find((r) => r.id === c)?.nome || (c === 'automatico' ? 'Automático' : 'Direto');
const num = (v) => Number(v || 0).toLocaleString('pt-BR');
const quando = (v) => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export default function CciUsoQuality() {
  const [horas, setHoras] = useState(24);
  const [redeId, setRedeId] = useState('');
  const [redes, setRedes] = useState([]);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [versao, setVersao] = useState(0); // sobe a cada "Atualizar"
  const [carregando, setCarregando] = useState(true);

  useEffect(() => { listarModosQuality().then(setRedes).catch(() => {}); }, []);

  useEffect(() => {
    let vivo = true;
    const ate = new Date();
    relatorioUsoQuality({ de: new Date(ate.getTime() - horas * 3_600_000), ate, redeId })
      .then((d) => { if (vivo) { setDados(d); setErro(''); } })
      .catch((e) => { if (vivo) setErro(e.message || 'Falha ao carregar o relatório.'); })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, [horas, redeId, versao]);

  const recarregar = useCallback((fn) => { setCarregando(true); fn(); }, []);
  const soma = (campo) => (dados?.redes || []).reduce((t, r) => t + Number(r[campo] || 0), 0);
  const picoMax = Math.max(0, ...(dados?.redes || []).map((r) => Number(r.pico_ips || 0)));

  return (
    <div>
      <PageHeader title="Uso da API Quality" description="Requisições do Portal CCI à Quality, recusas e IPs usados por rede">
        <button type="button" onClick={() => recarregar(() => setVersao((v) => v + 1))} disabled={carregando}
          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Atualizar
        </button>
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-gray-200/60 bg-white p-3">
        <select value={redeId} onChange={(e) => { const v = e.target.value; recarregar(() => setRedeId(v)); }} aria-label="Rede"
          className="h-9 min-w-[200px] rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100">
          <option value="">Todas as redes</option>
          {redes.map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}
        </select>
      </div>

      <div className="mb-6"><GraficoUsoQuality redeId={redeId} versao={versao} /></div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-gray-900">Resumo e IPs no período</h2>
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-gray-100 p-1">
          {PERIODOS.map((p) => (
            <button key={p.horas} type="button" aria-pressed={horas === p.horas}
              onClick={() => { if (horas !== p.horas) recarregar(() => setHoras(p.horas)); }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${horas === p.horas ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}>
              {p.rotulo}
            </button>
          ))}
        </div>
      </div>

      {erro && <p className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{erro}</p>}
      {!dados && !erro && <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-blue-500" /></div>}

      {dados && (
        <div className={`space-y-4 ${carregando ? 'opacity-60' : ''}`}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Numero Icon={Send} rotulo="Requisições" valor={num(soma('consultas'))} />
            <Numero Icon={Ban} rotulo="Recusadas (403)" valor={num(soma('recusadas'))} alerta={soma('recusadas') > 0} />
            <Numero Icon={AlertTriangle} rotulo="Mais IPs em 5 min" valor={num(picoMax)} alerta={picoMax > LIMITE_IPS} nota={`Limite da Quality: ${LIMITE_IPS} IPs`} />
            <Numero Icon={Globe} rotulo="IPs identificados" valor={num(dados.total_ips)} />
          </div>

          <p className="text-[12.5px] text-gray-500">
            A Quality conta os IPs diferentes que usam a mesma chave em 5 minutos. Nas telas em modo Direto, a hospedagem não
            informa o IP de cada consulta: pegamos amostras, então o número mostrado é o <strong>mínimo</strong> visto. Outros
            sistemas que usem a mesma chave (NotaOK, Visor360) não aparecem aqui, mas contam no limite.
          </p>

          <Tabela titulo="Por rede" vazio="Nenhuma requisição registrada no período."
            colunas={['Rede', 'Modo atual', '>Requisições', '>Recusadas', '>Outros erros', '>Mais IPs em 5 min', '>Vezes acima de 5', 'Último erro']}
            linhas={dados.redes.map((r) => [r.nome, nomeCaminho(r.modo), num(r.consultas), <Alerta key="r" v={r.recusadas} />, num(r.erros),
              <Alerta key="p" v={r.pico_ips} acimaDe={LIMITE_IPS} />, num(r.janelas_acima), <Texto key="e">{r.ultimo_erro}</Texto>])} />

          <Tabela titulo="IPs utilizados" vazio="Nenhum IP identificado no período."
            colunas={['IP', 'Tipo', 'Rede', 'Usado por', '>Requisições', '>Recusadas', 'Primeira vez', 'Última vez']}
            linhas={dados.ips.map((i) => [<span key="ip" className="font-mono">{i.ip}</span>, <Fonte key="f" fonte={i.fonte} />, i.rede,
              i.origens.split(', ').map(nomeOrigem).join(', '), i.fonte === 'amostra' ? '—' : num(i.consultas), i.fonte === 'amostra' ? '—' : <Alerta key="r" v={i.recusadas} />,
              quando(i.primeira), quando(i.ultima)])} />

          <Tabela titulo="Por origem e caminho" vazio="Nenhuma requisição registrada no período."
            colunas={['Origem', 'Caminho', '>Requisições', '>Recusadas', '>Outros erros']}
            linhas={dados.origens.map((o) => [nomeOrigem(o.origem), nomeCaminho(o.caminho), num(o.consultas), <Alerta key="r" v={o.recusadas} />, num(o.erros)])} />

          <Tabela titulo="Momentos de risco" descricao="Intervalos de 5 minutos com mais de 5 IPs ou com recusa da Quality (os 100 mais recentes)"
            vazio="Nenhum no período."
            colunas={['Início', 'Rede', '>IPs', '>Requisições', '>Recusadas']}
            linhas={dados.picos.map((p) => [quando(p.janela), p.rede, <Alerta key="s" v={p.qtd_ips} acimaDe={LIMITE_IPS} />, num(p.consultas), <Alerta key="r" v={p.recusadas} />])} />
        </div>
      )}
    </div>
  );
}

function Numero({ Icon: icone, rotulo, valor, nota, alerta }) {
  const Icon = icone;
  return (
    <div className="rounded-xl border border-gray-200/60 bg-white p-4 shadow-sm">
      <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500"><Icon className="h-3.5 w-3.5 shrink-0" /> {rotulo}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${alerta ? 'text-red-600' : 'text-gray-900'}`}>{valor}</p>
      {nota && <p className="text-[11px] text-gray-400">{nota}</p>}
    </div>
  );
}

// Coluna que começa com '>' é numérica (alinhada à direita)
function Tabela({ titulo, descricao, colunas, linhas, vazio }) {
  const direita = (i) => (colunas[i].startsWith('>') ? 'text-right tabular-nums' : 'text-left');
  return (
    <section className="overflow-hidden rounded-xl border border-gray-200/60 bg-white shadow-sm">
      <header className="border-b border-gray-100 px-4 py-3">
        <h3 className="text-sm font-semibold text-gray-900">{titulo}</h3>
        {descricao && <p className="text-[11.5px] text-gray-500">{descricao}</p>}
      </header>
      {linhas.length === 0 ? <p className="px-4 py-6 text-center text-sm text-gray-400">{vazio}</p> : (
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full text-[12.5px]">
            <thead className="sticky top-0 bg-gray-50 text-[11px] text-gray-500">
              <tr>{colunas.map((c, i) => <th key={c} className={`whitespace-nowrap px-4 py-2 font-medium ${direita(i)}`}>{c.replace('>', '')}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-gray-700">
              {linhas.map((l, n) => <tr key={n}>{l.map((v, i) => <td key={i} className={`whitespace-nowrap px-4 py-2 ${direita(i)}`}>{v}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Alerta({ v, acimaDe = 0 }) {
  return <span className={Number(v) > acimaDe ? 'font-semibold text-red-600' : ''}>{num(v)}</span>;
}
function Texto({ children }) {
  return <span className="block max-w-[320px] truncate text-gray-500" title={children || ''}>{children || '—'}</span>;
}
function Fonte({ fonte }) {
  const f = FONTES[fonte];
  return f ? <span title={f.dica} className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${f.classe}`}>{f.rotulo}</span> : '—';
}
