import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Menu, Moon, Sun, EyeOff, Eye } from 'lucide-react';
import { useAdminSession } from '../../hooks/useAuth';
import { useTheme } from '../../hooks/useTheme';
import { useAnonimizador } from '../../services/anonimizarService';
import NotificacoesBell from '../ui/NotificacoesBell';
import BotaoInstalarComputador from './BotaoInstalarComputador';
import LembreteRecorrentes from './LembreteRecorrentes';
import { usePageHeader } from './PageHeaderContext';
import LogoCCI from '../ui/LogoCCI';
import { logoutAdmin } from '../../lib/auth';
import { useModoMenu } from '../../lib/modoMenu';
import { filtrarNavegacao } from './adminNavegacao';
import { MenuTopo, ContaNoTopo } from './MenuTopo';

export default function Header({ onMenuClick, badges = {} }) {
  const session = useAdminSession();
  const usuario = session?.usuario;
  const { tema, alternar } = useTheme();
  const escuro = tema === 'dark';
  const { ativo: demoAtivo, setAtivo: setDemoAtivo } = useAnonimizador();
  // "Menu no topo": o menu vem para cá (≥lg) e o título vai para a página (TituloNaPagina)
  const topo = useModoMenu('admin') === 'topo';
  const navigate = useNavigate();
  const navigation = useMemo(() => (topo ? filtrarNavegacao(usuario) : []), [topo, usuario]);
  const sair = () => { logoutAdmin(); navigate('/admin', { replace: true }); };
  const { title: pageTitle, description: pageDescription } = usePageHeader();

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-gray-100 lg:border-b-0 bg-white px-3 sm:px-6">
      <div className={`flex items-center gap-4 min-w-0 flex-1 ${topo ? 'lg:flex-none' : ''}`}>
        <button
          onClick={onMenuClick}
          className="lg:hidden rounded p-2 text-gray-500 hover:bg-gray-100 transition-colors flex-shrink-0"
        >
          <Menu className="h-5 w-5" />
        </button>
        {topo && (
          <Link to="/admin/dashboard" className="hidden lg:flex flex-shrink-0 items-center gap-2.5 rounded-lg">
            <LogoCCI className="h-6 w-6 flex-shrink-0" title="CCI Admin" />
            <span className="hidden xl:block whitespace-nowrap">
              <span className="block font-display text-[14px] font-semibold leading-tight tracking-tight text-gray-900">CCI Admin</span>
              <span className="block text-[11px] leading-tight text-gray-400">Portal interno</span>
            </span>
          </Link>
        )}
        {/* Título da página — elevado pelo <PageHeader> via context.
            Fonte menor pra ficar fluido no topbar. */}
        {pageTitle && (
          <div className={`min-w-0 ${topo ? 'lg:hidden' : ''}`}>
            <h1 className="font-display text-sm font-semibold text-gray-900 leading-tight truncate">{pageTitle}</h1>
            {pageDescription && (
              <p className="text-[11px] text-gray-500 leading-tight truncate">{pageDescription}</p>
            )}
          </div>
        )}
      </div>

      {topo && <MenuTopo navigation={navigation} badges={badges} />}

      <div className={`flex flex-shrink-0 items-center gap-2 ${topo ? 'lg:gap-1' : ''}`}>
        {/* Só quando ainda não instalado neste computador */}
        <BotaoInstalarComputador compacto={topo} />

        <button onClick={() => setDemoAtivo(!demoAtivo)}
          title={demoAtivo ? 'Desligar modo demonstração (mostrar dados reais)' : 'Ligar modo demonstração (mascarar nome/CNPJ)'}
          className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
            demoAtivo
              ? 'bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200'
              : 'text-gray-500 hover:bg-gray-100 border border-transparent'
          }`}>
          {demoAtivo ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          <span className={topo ? 'hidden sm:inline lg:hidden 2xl:inline' : 'hidden sm:inline'}>{demoAtivo ? 'Modo demo' : 'Demo'}</span>
        </button>

        <button onClick={alternar}
          title={escuro ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
          className="rounded p-2 text-gray-500 hover:bg-gray-100 transition-colors">
          {escuro ? <Sun className="h-5 w-5 text-amber-500" /> : <Moon className="h-5 w-5" />}
        </button>

        {/* Contas recorrentes do BPO a lançar: fica até alguém marcar */}
        <LembreteRecorrentes />

        <NotificacoesBell usuarioId={usuario?.id} tema="admin" />

        {topo && <ContaNoTopo portal="admin" nome={usuario?.nome || 'Usuário'} detalhe={usuario?.email || ''} onSair={sair} />}
      </div>
    </header>
  );
}
