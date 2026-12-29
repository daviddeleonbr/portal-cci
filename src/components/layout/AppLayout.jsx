import { useState, Suspense } from 'react';
import CarregandoPagina from '../ui/CarregandoPagina';
import { Outlet, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import Sidebar from './Sidebar';
import Header from './Header';
import { PageHeaderProvider } from './PageHeaderContext';
import MolduraConteudo from './MolduraConteudo';
import TituloNaPagina from './TituloNaPagina';
import { useBadgesAdmin } from '../../hooks/useBadgesAdmin';
import { useModoMenu, classesModoMenu } from '../../lib/modoMenu';

export default function AppLayout() {
  // Desktop: sidebar recolhida que expande ao passar o mouse (sem estado).
  // Mobile: gaveta aberta pelo botão de menu do Header.
  // A gaveta guarda a rota em que foi aberta: navegar para outra rota a fecha
  // sozinha (estado derivado, sem setState em effect).
  const location = useLocation();
  const [abertoEm, setAbertoEm] = useState(null);
  const mobileOpen = abertoEm === location.pathname;
  const setMobileOpen = (abrir) => setAbertoEm(abrir ? location.pathname : null);
  // Recuo do conteúdo conforme o modo do menu (Expandido empurra 260px)
  const modoMenu = useModoMenu('admin');
  const margemMenu = classesModoMenu(modoMenu).margem;
  const badges = useBadgesAdmin();

  return (
    <PageHeaderProvider><div className="min-h-screen relative app-bg">
      {/* Decorative background - gradient mesh */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        {/* Soft blurred color blobs */}
        <div className="absolute top-[-10%] right-[-5%] w-[500px] h-[500px] rounded-full bg-blue-400/15 blur-[100px]" />
        <div className="absolute top-[30%] left-[20%] w-[450px] h-[450px] rounded-full bg-blue-400/10 blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[15%] w-[400px] h-[400px] rounded-full bg-blue-300/10 blur-[100px]" />
        <div className="absolute bottom-[20%] left-[-5%] w-[350px] h-[350px] rounded-full bg-blue-300/10 blur-[100px]" />

        {/* Soft vignette */}
        <div className="absolute inset-0 app-vignette" />
      </div>

      {/* Backdrop mobile */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-30 bg-black/40"
          onClick={() => setMobileOpen(false)} aria-hidden="true" />
      )}

      <Sidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} badges={badges} />
      {/* Depois da barra (peer): no "Expandir ao passar o mouse" acompanha a largura dela */}
      <MolduraConteudo portal="admin" />
      {/* Margem = largura da barra no modo atual; no "Expandir ao passar o mouse" ela acompanha a barra (peer-hover) e empurra o conteúdo */}
      <div className={`relative ${margemMenu} lg:mr-3 lg:transition-[margin] lg:duration-300`}>
        <Header onMenuClick={() => setMobileOpen(true)} badges={badges} />
        {/* lg: 24px entre o conteúdo e a moldura nos 4 lados — esquerda: 8 de respiro da
            barra + pl-8 (pl-6 + 8); direita/baixo somam o recuo da moldura (mr-3/bottom-3) */}
        <main className="p-4 sm:p-6 lg:pb-9 lg:pl-8 lg:pr-6 lg:pt-6">
          {/* Só fade (sem transform): um `transform` remanescente viraria containing
              block e quebraria `position: fixed/sticky` dentro das páginas (ex.:
              FiltrosFlutuantes) — igual ao ClienteLayout. */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3 }}
          >
            {/* Menu no topo: o título sai do cabeçalho (que vira o menu) e vem para a página */}
            {modoMenu === 'topo' && <TituloNaPagina />}
            {/* Página carrega sob demanda: o menu/cabeçalho ficam na tela */}
            <Suspense fallback={<CarregandoPagina />}>
              <Outlet />
            </Suspense>
          </motion.div>
        </main>
      </div>
    </div></PageHeaderProvider>
  );
}
