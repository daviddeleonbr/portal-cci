import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useClienteSession } from './useAuth';
import * as pendenciasService from '../services/pendenciasService';

// Contadores do menu do cliente (chave = `badgeKey` do item). Hoje só
// "Pendências" — ABERTAS p/ esse usuário (escopo de rede/empresa + destinatário
// + janela). Reconta a cada troca de página.
export function useBadgesCliente() {
  const location = useLocation();
  const session = useClienteSession();
  const escopo = useMemo(() => pendenciasService.escopoDaSessao(session),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session?.usuario?.id, session?.chaveApi?.id, session?.asRede?.id, (session?.clientesRede || []).map(c => c.id).join(',')]);
  const [badges, setBadges] = useState({});
  useEffect(() => {
    if (!escopo.chaveApiId && !escopo.asRedeId && escopo.clientesIds.length === 0) return;
    let cancelado = false;
    (async () => {
      try {
        const n = await pendenciasService.contarAbertasCliente(escopo);
        if (!cancelado) setBadges({ pendencias: n });
      } catch { /* silencioso */ }
    })();
    return () => { cancelado = true; };
  }, [escopo, location.pathname]);
  return badges;
}
