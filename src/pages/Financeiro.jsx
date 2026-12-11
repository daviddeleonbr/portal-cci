// Página unificada "Financeiro" — agrupa Contas a Pagar, Contas a Receber e o
// Banco Inter (conta da própria CCI) em abas (igual o que fizemos na página
// Notas Fiscais).
//
// As páginas filhas (`CciContasPagar` e `Boletos`) aceitam a prop `embedded`
// que oculta o próprio PageHeader e injeta o botão de ação inline antes
// dos KPIs.

import { useState } from 'react';
import { ArrowUpRight, ArrowDownLeft, Landmark } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import AbasPagina from '../components/ui/AbasPagina';
import CciContasPagar from './CciContasPagar';
import Boletos from './Boletos';
import BancoInterPainel from '../components/financeiro/BancoInterPainel';
import { useAdminSession } from '../hooks/useAuth';

export default function Financeiro() {
  const session = useAdminSession();
  // Banco Inter: só quem tem a permissão (dados bancários da CCI).
  const podeInter = (session?.usuario?.permissoes || []).includes('banco_inter');

  // URL inicial escolhe a aba: /contas-receber → receber, /banco-inter → inter.
  const [aba, setAba] = useState(() => {
    const p = typeof window !== 'undefined' ? window.location.pathname : '';
    if (p.includes('/banco-inter')) return 'inter';
    if (p.includes('/contas-receber')) return 'receber';
    return 'pagar';
  });
  const abaAtiva = aba === 'inter' && !podeInter ? 'pagar' : aba;

  const abas = [
    { id: 'pagar', rotulo: 'Contas a Pagar', Icon: ArrowUpRight },
    { id: 'receber', rotulo: 'Contas a Receber', Icon: ArrowDownLeft },
    ...(podeInter ? [{ id: 'inter', rotulo: 'Banco Inter', Icon: Landmark }] : []),
  ];

  return (
    <div>
      <PageHeader title="Financeiro" description="Contas a pagar e a receber da CCI" />

      <AbasPagina rotulo="Financeiro" abas={abas} ativa={abaAtiva} onTrocar={setAba}>
        {abaAtiva === 'pagar'   && <CciContasPagar embedded />}
        {abaAtiva === 'receber' && <Boletos        embedded />}
        {abaAtiva === 'inter'   && <BancoInterPainel />}
      </AbasPagina>
    </div>
  );
}
