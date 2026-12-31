// Admin → Configurações → API Quality: por onde cada rede Webposto busca os dados
// (direto ou pelos repassadores de IP fixo). DECISIONS D48.
import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, PlugZap, Save, XCircle } from 'lucide-react';
import Toast from '../ui/Toast';
import { REPASSADORES, destinosDoModo, modoDisponivel } from '../../../supabase/functions/_shared/qualityDestinos.js';
import { listarModosQuality, salvarModoQuality, testarCaminhoQuality } from '../../services/qualityModoService';

const MODOS = [
  { id: 'direto', rotulo: 'Direto (padrão)' },
  ...REPASSADORES.map((r) => ({ id: r.id, rotulo: r.ativo ? `${r.nome} (${r.local})` : `${r.nome} (ainda não instalado)` })),
  { id: 'automatico', rotulo: 'Automático (1 e, se cair, 2)' },
];
const CAMINHOS = [
  { id: 'direto', nome: 'Direto', ip: 'IP variável' },
  ...REPASSADORES.filter((r) => r.ativo).map((r) => ({ id: r.id, nome: r.nome, ip: `IP ${r.ip}` })),
];
const nomeCaminho = (id) => CAMINHOS.find((c) => c.id === id)?.nome || id;

export default function AbaApiQuality() {
  const [redes, setRedes] = useState(null);
  const [erro, setErro] = useState('');
  const [toast, setToast] = useState({ show: false, type: 'success', message: '' });
  const notificar = (type, message) => setToast({ show: true, type, message });

  useEffect(() => {
    let vivo = true;
    listarModosQuality()
      .then((r) => { if (vivo) setRedes(r); })
      .catch((e) => { if (vivo) setErro(e.message || 'Falha ao carregar as redes.'); });
    return () => { vivo = false; };
  }, []);

  if (erro) return <p className="py-6 text-center text-sm text-red-600">{erro}</p>;
  if (!redes) return <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-blue-500" /></div>;

  return (
    <div className="max-w-3xl space-y-4">
      <Toast {...toast} onClose={() => setToast((t) => ({ ...t, show: false }))} />
      <div className="space-y-1.5 text-[12.5px] text-gray-500">
        <p>
          A Quality só aceita a mesma chave em até 5 IPs diferentes a cada 5 minutos. No modo <strong>Direto</strong> os
          IPs variam; pelos <strong>repassadores</strong> as consultas saem sempre do mesmo IP.
        </p>
        <p>
          A escolha vale para as telas e para as sincronizações da rede. <strong>Testar</strong> não muda nada para os
          clientes. Ao salvar, telas já abertas passam a usar o novo caminho em cerca de 1 minuto.
        </p>
      </div>
      {redes.length === 0
        ? <p className="py-6 text-center text-sm text-gray-400">Nenhuma rede Webposto.</p>
        : redes.map((r) => (
          <CartaoRede key={r.id} rede={r} notificar={notificar}
            onSalvo={(modo) => setRedes((l) => l.map((x) => (x.id === r.id ? { ...x, modo_quality: modo } : x)))} />
        ))}
    </div>
  );
}

function CartaoRede({ rede, onSalvo, notificar }) {
  const [modo, setModo] = useState(rede.modo_quality);
  const [resultados, setResultados] = useState({}); // caminho → { ok, ms, erro } | 'testando'
  const [ocupado, setOcupado] = useState('');       // '' | 'testar' | 'salvar'
  const [recusado, setRecusado] = useState('');     // caminho que falhou no teste ao salvar
  const mudou = modo !== rede.modo_quality;

  // Um caminho por vez, para os tempos serem comparáveis.
  const testar = async (ids) => {
    setResultados(Object.fromEntries(ids.map((id) => [id, 'testando'])));
    const todos = {};
    for (const id of ids) {
      todos[id] = await testarCaminhoQuality(rede.chave, id);
      setResultados((r) => ({ ...r, [id]: todos[id] }));
    }
    return todos;
  };

  const aoTestar = async () => {
    setOcupado('testar');
    try { await testar(CAMINHOS.map((c) => c.id)); } finally { setOcupado(''); }
  };

  // Testa antes de trocar para um repassador. Se falhar, só salva com confirmação: a
  // chave pode estar bloqueada justamente porque o portal ainda sai por IPs variáveis,
  // e aí o teste só passa depois da troca. Voltar ao direto é sempre livre.
  const aoSalvar = async ({ forcar = false } = {}) => {
    setOcupado('salvar'); setRecusado('');
    try {
      if (modo !== 'direto' && !forcar) {
        const res = await testar(destinosDoModo(modo));
        const falhou = Object.keys(res).find((id) => !res[id].ok);
        if (falhou) { setRecusado(falhou); return; }
      }
      const salvo = await salvarModoQuality(rede.id, modo);
      onSalvo(salvo.modo_quality);
      notificar('success', `${rede.nome}: caminho atualizado${forcar ? ', mesmo com o teste recusado' : ''}.`);
    } catch (e) { notificar('error', e.message || 'Não foi possível salvar.'); }
    finally { setOcupado(''); }
  };

  return (
    <div className="rounded-xl border border-gray-200/60 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-[150px] flex-1 text-sm font-semibold text-gray-900">{rede.nome}</h3>
        <select value={modo} onChange={(e) => { setModo(e.target.value); setRecusado(''); }} disabled={!!ocupado} aria-label={`Caminho da ${rede.nome}`}
          className="h-9 rounded-lg border border-gray-200 px-2.5 text-[13px] text-gray-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100">
          {MODOS.map((m) => <option key={m.id} value={m.id} disabled={!modoDisponivel(m.id)}>{m.rotulo}</option>)}
        </select>
        <button type="button" onClick={aoTestar} disabled={!!ocupado}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 px-3 text-[13px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          {ocupado === 'testar' ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />} Testar
        </button>
        <button type="button" onClick={() => aoSalvar()} disabled={!mudou || !!ocupado}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-[13px] font-medium text-white hover:bg-blue-700 disabled:opacity-40">
          {ocupado === 'salvar' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Salvar
        </button>
      </div>
      {mudou && !ocupado && !recusado && (
        <p className="mt-2 flex items-center gap-1 text-[11.5px] text-amber-700">
          <AlertCircle className="h-3.5 w-3.5" /> Alteração não salva.{modo !== 'direto' && ' O caminho é testado antes de salvar.'}
        </p>
      )}
      {Object.keys(resultados).length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t border-gray-100 pt-3" aria-live="polite">
          {CAMINHOS.filter((c) => resultados[c.id]).map((c) => <LinhaResultado key={c.id} caminho={c} r={resultados[c.id]} />)}
        </ul>
      )}
      {recusado && !ocupado && (
        <div role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[12.5px] text-amber-800">
          <p className="font-semibold">Nada foi salvo: o teste do {nomeCaminho(recusado)} falhou.</p>
          <p className="mt-1">
            Se a mensagem acima fala em <strong>IP não autorizado</strong>, a chave pode ter passado do limite de IPs, e trocar o
            caminho ajuda a liberá-la. Em outros erros, salvar pode deixar as telas e as sincronizações desta rede sem dados até
            você voltar para o Direto.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" onClick={() => aoSalvar({ forcar: true })}
              className="h-8 rounded-lg bg-amber-600 px-3 text-[12.5px] font-medium text-white hover:bg-amber-700">Salvar mesmo assim</button>
            <button type="button" onClick={() => { setRecusado(''); setModo(rede.modo_quality); }}
              className="h-8 rounded-lg border border-amber-300 px-3 text-[12.5px] font-medium text-amber-800 hover:bg-amber-100">Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}

function LinhaResultado({ caminho, r }) {
  const testando = r === 'testando';
  return (
    <li className="flex items-start gap-2 text-[12.5px]">
      {testando ? <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-gray-400" />
        : r.ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
          : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />}
      <span className="text-gray-700">
        <strong className="font-medium">{caminho.nome}</strong> <span className="text-gray-400">({caminho.ip})</span>{' '}
        {testando ? 'testando…' : r.ok ? `funcionou em ${(r.ms / 1000).toFixed(1).replace('.', ',')} s` : r.erro}
      </span>
    </li>
  );
}
