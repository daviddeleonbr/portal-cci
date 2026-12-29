import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import * as pendenciasService from '../services/pendenciasService';

// Contadores do menu do admin (chave = `badgeKey` do item) — usados pela barra
// lateral e pelo menu no topo. Reconta a cada troca de página (o admin pode ter
// resolvido algo na anterior). Se falhar, o contador fica zerado.
export function useBadgesAdmin() {
  const { pathname } = useLocation();
  const [badges, setBadges] = useState({});
  useEffect(() => {
    let cancelado = false;
    pendenciasService.contarAbertasAdmin().catch(() => 0)
      .then((pendencias) => { if (!cancelado) setBadges({ pendencias }); });
    return () => { cancelado = true; };
  }, [pathname]);
  return badges;
}
