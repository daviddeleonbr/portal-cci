// Aviso que aparece ao ABRIR o app quando a CCI tem pendências esperando esse
// usuário. É só um chamado: diz que há pendências que merecem atenção e, ao
// clicar, leva para a página Pendências — é lá que ele lê e responde.
// "Agora não" fecha; volta na próxima vez que abrir o app, enquanto houver
// pendência esperando por ele (regra em pendenciasParaModal).
//
// "Abrir o app" = cada carregamento da página (abrir, recarregar) e cada login.
// O "já mostrei" fica só na memória (por usuário + login): navegar entre as
// páginas não repete o aviso. Antes ficava no sessionStorage, que no computador
// sobrevive a sair/entrar, ao F5 e até a reabrir a aba — o aviso não voltava.

import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { X, AlertTriangle, ArrowRight } from 'lucide-react';
import { useClienteSession } from '../../../hooks/useAuth';
import * as svc from '../../../services/pendenciasService';

let avisoMostradoPara = null; // `${usuarioId}|${loggedAt}` do último aviso mostrado neste carregamento

export default function ModalPendenciasLogin() {
  const session = useClienteSession();
  const navigate = useNavigate();
  const location = useLocation();
  const tipoCliente = session?.tipoCliente;
  const escopo = useMemo(() => svc.escopoDaSessao(session),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session?.usuario?.id, session?.chaveApi?.id, session?.asRede?.id, (session?.clientesRede || []).map(c => c.id).join(',')]);
  const idSessao = String(escopo.usuarioId || escopo.chaveApiId || escopo.asRedeId || '');
  const chaveSessao = idSessao ? `${idSessao}|${session?.loggedAt || ''}` : '';
  const paginaPendencias = `/cliente/${tipoCliente === 'autosystem' ? 'autosystem' : 'webposto'}/pendencias`;

  const [total, setTotal] = useState(0);
  const [fechado, setFechado] = useState(false);

  const marcarMostrado = () => { avisoMostradoPara = chaveSessao; };

  useEffect(() => {
    if (!chaveSessao) return undefined;
    // Já mostrado neste carregamento pra esse login: não repete ao navegar
    if (avisoMostradoPara === chaveSessao) { setFechado(true); return undefined; }
    setFechado(false); setTotal(0); // outro login na mesma página: avalia de novo
    let vivo = true;
    (async () => {
      try {
        const lista = await svc.pendenciasParaModal(escopo);
        if (!vivo) return;
        setTotal(lista.length);
        // Registra visualização (pra recorrência): quando uma pendência
        // recorrente é EXIBIDA, marca data — assim só reaparece na próxima
        // ocorrência do padrão (diária/semanal/etc).
        const clienteIdRastreio = escopo.clientesIds[0] || session?.cliente?.id;
        lista.filter(svc.temRecorrencia).forEach(p => {
          svc.registrarVisualizacao({ pendenciaId: p.id, clienteId: clienteIdRastreio })
            .catch(() => { /* noop */ });
        });
      } catch {
        if (vivo) setTotal(0);
      }
    })();
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveSessao, escopo.clientesIds.join(',')]);

  // Já está na página Pendências (ex.: veio pela notificação): o aviso não
  // tem o que dizer — conta como mostrado nessa sessão.
  const jaNaPagina = location.pathname.startsWith(paginaPendencias);
  useEffect(() => {
    if (jaNaPagina && total > 0 && !fechado) { marcarMostrado(); setFechado(true); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jaNaPagina, total]);

  if (fechado || total === 0 || jaNaPagina) return null;

  const fechar = () => { marcarMostrado(); setFechado(true); };
  const abrir = () => { fechar(); navigate(paginaPendencias); };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      role="dialog" aria-modal="true" aria-labelledby="aviso-pendencias-titulo">
      <div className="relative w-full max-w-sm">
        <button onClick={abrir}
          className="group w-full bg-white rounded-2xl shadow-2xl border border-amber-200 p-6 text-center hover:border-amber-400 focus:outline-none focus-visible:ring-4 focus-visible:ring-amber-200 transition-colors">
          <span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-amber-100">
            <AlertTriangle className="h-7 w-7 text-amber-600" />
          </span>
          <span id="aviso-pendencias-titulo" className="block text-[16px] font-bold text-gray-900">
            {total === 1 ? 'Você tem 1 pendência' : `Você tem ${total} pendências`}
          </span>
          <span className="mt-1 block text-[13px] text-gray-600 leading-relaxed">
            {total === 1
              ? 'A CCI precisa da sua atenção em um assunto.'
              : 'A CCI precisa da sua atenção em alguns assuntos.'}
          </span>
          <span className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 group-hover:bg-amber-700 px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm transition-colors">
            Ver {total === 1 ? 'pendência' : 'pendências'}
            <ArrowRight className="h-4 w-4" />
          </span>
        </button>
        <button onClick={fechar} aria-label="Fechar aviso"
          className="absolute top-2 right-2 h-9 w-9 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100">
          <X className="h-4 w-4" />
        </button>
        <button onClick={fechar}
          className="mt-3 w-full text-center text-[12.5px] font-medium text-white/90 hover:text-white">
          Agora não
        </button>
      </div>
    </div>
  );
}
