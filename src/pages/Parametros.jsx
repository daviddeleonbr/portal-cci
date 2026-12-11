import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Layers, Link2, FlaskConical, Wallet } from 'lucide-react';
import AbasPagina from '../components/ui/AbasPagina';

const tabs = [
  { name: 'Máscaras DRE', href: '/admin/parametros/mascaras', icon: Layers },
  { name: 'Máscaras Fluxo de Caixa', href: '/admin/parametros/fluxo-caixa', icon: Wallet },
  { name: 'Mapeamento', href: '/admin/parametros/mapeamento', icon: Link2 },
  { name: 'Análise de Lançamentos', href: '/admin/parametros/analise-lancamentos', icon: FlaskConical },
];

export default function Parametros() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // A URL é quem escolhe a aba (cada uma é uma rota filha); clicar navega
  const ativa = tabs.find(t => pathname === t.href || pathname.startsWith(`${t.href}/`))?.href;

  return (
    <div>
      <AbasPagina rotulo="Parâmetros" ativa={ativa} onTrocar={navigate} margem="mb-5"
        abas={tabs.map(t => ({ id: t.href, rotulo: t.name, Icon: t.icon }))}>
        <Outlet />
      </AbasPagina>
    </div>
  );
}
