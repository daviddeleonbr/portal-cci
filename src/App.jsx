import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import NovaVersaoToast from './components/ui/NovaVersaoToast';
import ManifestoPortal from './components/layout/ManifestoPortal';

// Landing
import LandingPage from './pages/LandingPage';
import LandingPortal from './pages/LandingPortal';
import LandingVisor360 from './pages/LandingVisor360';
import LandingBpoFinanceiro from './pages/LandingBpoFinanceiro';
import PoliticaPrivacidade from './pages/PoliticaPrivacidade';
// Landing de campanha pesada em animação: carrega sob demanda (não entra no bundle do portal)
const LandingBpoPostos = lazy(() => import('./pages/LandingBpoPostos'));
import PropostaPublica from './pages/PropostaPublica';
// import SolicitarOrcamento from './pages/SolicitarOrcamento'; // INATIVO — uso futuro

// Admin
import AppLayout from './components/layout/AppLayout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Financeiro from './pages/Financeiro';
import Cadastros from './pages/Cadastros';
import Contratos from './pages/Contratos';
import NotasFiscais from './pages/NotasFiscais';
import Boletos from './pages/Boletos';
import Clientes from './pages/Clientes';
import Relatorios from './pages/Relatorios';
import Parametros from './pages/Parametros';
import Parametrizacoes from './pages/Parametrizacoes';
import Mapeamento from './pages/Mapeamento';
import ContasAnalise from './pages/ContasAnalise';
import ParametrizacoesFluxo from './pages/ParametrizacoesFluxo';
import Colaboradores from './pages/Colaboradores';
import RelatorioDREAsRede from './pages/RelatorioDREAsRede';
import RelatoriosConsultoria, { RedirecionarRelatorioAntigo, RelatorioDaEmpresa, RelatorioDaRede } from './pages/RelatoriosConsultoria';
import CciPlanoContas from './pages/CciPlanoContas';
import CciFornecedores from './pages/CciFornecedores';
import CciContasPagar from './pages/CciContasPagar';
import CciMotivos from './pages/CciMotivos';
import CciUsuarios from './pages/CciUsuarios';
import BpoConciliacaoCaixas from './pages/BpoConciliacaoCaixas';
import ConsultoriaAnaliseCartoes from './pages/ConsultoriaAnaliseCartoes';
import BpoCaixaAdministrativo from './pages/BpoCaixaAdministrativo';
import BpoAlteracoesCaixas from './pages/BpoAlteracoesCaixas';
import CciRelatoriosBi from './pages/CciRelatoriosBi';
import CciUsoPortal from './pages/CciUsoPortal';
import AdminConfiguracoes from './pages/AdminConfiguracoes';

// Cliente
import ClienteLayout from './components/layout/cliente/ClienteLayout';
import ClienteLogin from './pages/cliente/ClienteLogin';
import ClienteRedefinirSenha from './pages/cliente/ClienteRedefinirSenha';
import ClienteCriarSenha from './pages/cliente/ClienteCriarSenha';
// Cliente Webposto
import WpDashboard from './pages/cliente/webposto/ClienteDashboard';
import WpDRE from './pages/cliente/webposto/ClienteDRE';
import WpFluxoCaixa from './pages/cliente/webposto/ClienteFluxoCaixa';
import WpDocumentos from './pages/cliente/webposto/ClienteDocumentos';
import WpContasPagar from './pages/cliente/webposto/ClienteContasPagar';
import WpContasReceber from './pages/cliente/webposto/ClienteContasReceber';
import WpSangrias from './pages/cliente/webposto/ClienteSangrias';
import ClienteFechamentoCaixa from './pages/cliente/ClienteFechamentoCaixa';
import WpUsuarios from './pages/cliente/webposto/ClienteUsuarios';
import WpComercialVendas from './pages/cliente/webposto/ClienteComercialVendas';
import WpPendencias from './pages/cliente/webposto/ClientePendencias';
import WpComercialOperacao from './pages/cliente/webposto/ClienteComercialOperacao';
import WpComercialProdutividade from './pages/cliente/webposto/ClienteComercialProdutividade';
import WpEstoques from './pages/cliente/webposto/ClienteEstoques';
import WpNotasFiscais from './pages/cliente/webposto/ClienteNotasFiscais';
import WpNotaFiscalDetalhe from './pages/cliente/webposto/ClienteNotaFiscalDetalhe';
import AdminNfManifestacao from './pages/AdminNfManifestacao';
import AdminNfManifestacaoDetalhe from './pages/AdminNfManifestacaoDetalhe';
import WpOutrasContas from './pages/cliente/webposto/ClienteOutrasContas';
import AdminOutrasContas from './pages/AdminOutrasContas';
import AdminWebpostoSync from './pages/AdminWebpostoSync';
import AdminPortalDemo from './pages/AdminPortalDemo';
import AdminPendencias from './pages/AdminPendencias';
import AdminExportacaoContabil from './pages/AdminExportacaoContabil';
// import AdminOrcamentoSolicitacoes from './pages/AdminOrcamentoSolicitacoes'; // INATIVO — uso futuro
import WpConfiguracoes from './pages/cliente/webposto/ClienteConfiguracoes';
import ClienteRelatoriosBi from './pages/cliente/webposto/ClienteRelatoriosBi';
// Cliente Autosystem (esqueletos — implementados página a página)
import AsDashboard from './pages/cliente/autosystem/ClienteDashboard';
import AsDRE from './pages/cliente/autosystem/ClienteDRE';
import AsCompras from './pages/cliente/autosystem/ClienteCompras';
import AsFluxoCaixa from './pages/cliente/autosystem/ClienteFluxoCaixa';
import AsDocumentos from './pages/cliente/autosystem/ClienteDocumentos';
import AsContasPagar from './pages/cliente/autosystem/ClienteContasPagar';
import AsContasReceber from './pages/cliente/autosystem/ClienteContasReceber';
import AsNotasFiscais from './pages/cliente/autosystem/ClienteNotasFiscais';
import AsSangrias from './pages/cliente/autosystem/ClienteSangrias';
import ClienteTarefas from './pages/cliente/ClienteTarefas';
import AdminTarefas from './pages/AdminTarefas';
import ClienteAcessos from './pages/cliente/ClienteAcessos';
import ClienteBpoContasPagar from './pages/cliente/ClienteBpoContasPagar';
import ClienteBpoContasReceber from './pages/cliente/ClienteBpoContasReceber';
import BpoContasPagar from './pages/BpoContasPagar';
import BpoContasReceber from './pages/BpoContasReceber';
import AdminAcessos from './pages/AdminAcessos';
import AdminLmc from './pages/AdminLmc';
import WpLmc from './pages/cliente/webposto/ClienteLmc';
import AsUsuarios from './pages/cliente/autosystem/ClienteUsuarios';
import AsComercialVendas from './pages/cliente/autosystem/ClienteComercialVendas';
import AsComercialOperacao from './pages/cliente/autosystem/ClienteComercialOperacao';
import AsComercialProdutividade from './pages/cliente/autosystem/ClienteComercialProdutividade';
import AsEstoques from './pages/cliente/autosystem/ClienteEstoques';
import AsConfiguracoes from './pages/cliente/autosystem/ClienteConfiguracoes';

// Auth
import { RequireAdmin, RequireNivelAdmin, RequirePermissaoAdmin, RequireDashboardAdmin, RequireCliente, RequirePermissaoCliente, RequireDashboardCliente } from './components/auth/RequireAuth';
import ErrorBoundary from './components/ui/ErrorBoundary';

export default function App() {
  return (
    <BrowserRouter>
      <ManifestoPortal />
      <Routes>
        {/* Landing comercial pública */}
        <Route path="/" element={<LandingPage />} />
        {/* Landing de vendas — BPO Financeiro (campanha) */}
        <Route path="/bpo-financeiro" element={<LandingBpoFinanceiro />} />
        {/* Landing de vendas — BPO de fechamento de caixas, conciliação de extratos e LMC */}
        <Route path="/bpo-postos" element={<Suspense fallback={<div className="min-h-screen bg-[#F7F7F7]" />}><LandingBpoPostos /></Suspense>} />
        {/* Política de Privacidade (pública, LGPD) — alias /privacidade */}
        <Route path="/politica-privacidade" element={<PoliticaPrivacidade />} />
        <Route path="/privacidade" element={<Navigate to="/politica-privacidade" replace />} />
        {/* Proposta pública (calculadora read-only) — link por token */}
        <Route path="/proposta/:token" element={<PropostaPublica />} />
        {/* Rota /solicitar-orcamento desativada temporariamente — uso futuro */}
        {/* <Route path="/solicitar-orcamento" element={<SolicitarOrcamento />} /> */}
        {/* Seletor de portais (admin / cliente) */}
        <Route path="/portais" element={<LandingPortal />} />
        {/* Seletor do Visor360 (webposto / autosystem) */}
        <Route path="/visor360" element={<LandingVisor360 />} />

        {/* Admin Portal */}
        <Route path="/admin" element={<Login />} />
        <Route element={<RequireAdmin><AppLayout /></RequireAdmin>}>
          <Route path="/admin/dashboard" element={<RequireDashboardAdmin><Dashboard /></RequireDashboardAdmin>} />

          {/* Cadastros — página única com tabs (Clientes, Colaboradores,
              Usuários, Fornecedores, Plano de Contas, Motivos).
              Todos os paths antigos continuam funcionando — a URL controla
              a aba inicial. */}
          <Route path="/admin/cadastros"     element={<RequirePermissaoAdmin qualquer={['clientes', 'colaboradores', 'usuarios', 'fornecedores', 'plano_contas', 'motivos']}><Cadastros /></RequirePermissaoAdmin>} />
          <Route path="/admin/clientes"      element={<RequirePermissaoAdmin qualquer={['clientes', 'colaboradores', 'usuarios', 'fornecedores', 'plano_contas', 'motivos']}><Cadastros /></RequirePermissaoAdmin>} />
          <Route path="/admin/colaboradores" element={<RequirePermissaoAdmin qualquer={['clientes', 'colaboradores', 'usuarios', 'fornecedores', 'plano_contas', 'motivos']}><Cadastros /></RequirePermissaoAdmin>} />

          {/* Parametros (tabs: Mascaras DRE | Mapeamento) */}
          <Route path="/admin/parametros" element={<RequirePermissaoAdmin permissao="parametros"><Parametros /></RequirePermissaoAdmin>}>
            <Route index element={<Navigate to="mascaras" replace />} />
            <Route path="mascaras" element={<Parametrizacoes />} />
            <Route path="fluxo-caixa" element={<ParametrizacoesFluxo />} />
            <Route path="mapeamento" element={<Mapeamento />} />
            <Route path="analise-lancamentos" element={<ContasAnalise />} />
          </Route>
          {/* Legacy redirects */}
          <Route path="/admin/parametrizacoes" element={<Navigate to="/admin/parametros/mascaras" replace />} />
          <Route path="/admin/parametrizacoes/mascaras" element={<Navigate to="/admin/parametros/mascaras" replace />} />
          <Route path="/admin/parametrizacoes/mapeamento" element={<Navigate to="/admin/parametros/mapeamento" replace />} />

          {/* Cadastros CCI — todos os paths abrem a página única <Cadastros /> */}
          <Route path="/admin/cadastros/plano-contas" element={<RequirePermissaoAdmin qualquer={['clientes', 'colaboradores', 'usuarios', 'fornecedores', 'plano_contas', 'motivos']}><Cadastros /></RequirePermissaoAdmin>} />
          <Route path="/admin/cadastros/fornecedores" element={<RequirePermissaoAdmin qualquer={['clientes', 'colaboradores', 'usuarios', 'fornecedores', 'plano_contas', 'motivos']}><Cadastros /></RequirePermissaoAdmin>} />
          <Route path="/admin/cadastros/motivos"     element={<RequirePermissaoAdmin qualquer={['clientes', 'colaboradores', 'usuarios', 'fornecedores', 'plano_contas', 'motivos']}><Cadastros /></RequirePermissaoAdmin>} />
          <Route path="/admin/cadastros/usuarios"    element={<RequirePermissaoAdmin qualquer={['clientes', 'colaboradores', 'usuarios', 'fornecedores', 'plano_contas', 'motivos']}><Cadastros /></RequirePermissaoAdmin>} />

          {/* Financeiro CCI — página única com tabs (Contas a Pagar / Receber).
              Os 3 paths abrem o mesmo componente; a URL controla a aba inicial. */}
          <Route path="/admin/financeiro"                 element={<RequirePermissaoAdmin permissao="contas_pagar"><Financeiro /></RequirePermissaoAdmin>} />
          <Route path="/admin/financeiro/contas-pagar"    element={<RequirePermissaoAdmin permissao="contas_pagar"><Financeiro /></RequirePermissaoAdmin>} />
          <Route path="/admin/financeiro/contas-receber"  element={<RequirePermissaoAdmin permissao="contas_pagar"><Financeiro /></RequirePermissaoAdmin>} />
          <Route path="/admin/financeiro/banco-inter"     element={<RequirePermissaoAdmin permissao="contas_pagar"><Financeiro /></RequirePermissaoAdmin>} />
          <Route path="/admin/boletos" element={<RequirePermissaoAdmin permissao="contas_pagar"><Boletos /></RequirePermissaoAdmin>} />

          {/* Fiscal */}
          <Route path="/admin/notas-fiscais" element={<RequirePermissaoAdmin permissao="fiscal"><NotasFiscais /></RequirePermissaoAdmin>} />
          <Route path="/admin/fiscal/manifestacao" element={<RequirePermissaoAdmin permissao="notas_fiscais"><AdminNfManifestacao /></RequirePermissaoAdmin>} />
          <Route path="/admin/fiscal/manifestacao/:id" element={<RequirePermissaoAdmin permissao="notas_fiscais"><AdminNfManifestacaoDetalhe /></RequirePermissaoAdmin>} />
          <Route path="/admin/bpo/outras-contas" element={<RequirePermissaoAdmin permissao="outras_contas"><AdminOutrasContas /></RequirePermissaoAdmin>} />
          <Route path="/admin/webposto-sync" element={<RequirePermissaoAdmin permissao="webposto_sync"><AdminWebpostoSync /></RequirePermissaoAdmin>} />
          <Route path="/admin/portal-demo" element={<RequirePermissaoAdmin permissao="portal_demo"><AdminPortalDemo /></RequirePermissaoAdmin>} />
          <Route path="/admin/pendencias" element={<RequirePermissaoAdmin permissao="pendencias"><AdminPendencias /></RequirePermissaoAdmin>} />
          <Route path="/admin/tarefas" element={<RequirePermissaoAdmin permissao="tarefas"><AdminTarefas /></RequirePermissaoAdmin>} />
          <Route path="/admin/acessos" element={<RequirePermissaoAdmin permissao="acessos"><AdminAcessos /></RequirePermissaoAdmin>} />
          <Route path="/admin/bpo/lmc" element={<RequirePermissaoAdmin permissao="lmc"><AdminLmc /></RequirePermissaoAdmin>} />
          <Route path="/admin/bpo/contas-pagar" element={<RequirePermissaoAdmin permissao="bpo_contas_pagar"><BpoContasPagar /></RequirePermissaoAdmin>} />
          <Route path="/admin/bpo/contas-receber" element={<RequirePermissaoAdmin permissao="bpo_contas_receber"><BpoContasReceber /></RequirePermissaoAdmin>} />
          {/* Rota desativada temporariamente — uso futuro */}
          {/* <Route path="/admin/orcamento-solicitacoes" element={<AdminOrcamentoSolicitacoes />} /> */}
          <Route path="/admin/fiscal/notas-fiscais" element={<RequirePermissaoAdmin permissao="fiscal"><NotasFiscais /></RequirePermissaoAdmin>} />
          <Route path="/admin/fiscal/agendamento" element={<RequirePermissaoAdmin permissao="fiscal"><NotasFiscais /></RequirePermissaoAdmin>} />

          {/* Contratos — gestão de contratos ativos, propostas e catálogo de serviços */}
          <Route path="/admin/contratos" element={<RequirePermissaoAdmin permissao="contratos"><Contratos /></RequirePermissaoAdmin>} />

          {/* Ferramentas — restritas ao admin nível 3 */}
          <Route path="/admin/ferramentas/exportacao-contabil" element={<RequireNivelAdmin nivel={3}><AdminExportacaoContabil /></RequireNivelAdmin>} />

          {/* Relatórios da consultoria: um item por relatório na sidebar, com rede/empresa no topo */}
          <Route path="/admin/consultoria/analise-cartoes" element={<RequireNivelAdmin nivel={3}><ConsultoriaAnaliseCartoes /></RequireNivelAdmin>} />
          <Route path="/admin/consultoria/:tipo" element={<RequirePermissaoAdmin permissao="relatorios_cliente"><RelatoriosConsultoria /></RequirePermissaoAdmin>}>
            <Route path="empresa/:clienteId" element={<RelatorioDaEmpresa />} />
            <Route path="rede/:chaveApiId" element={<RelatorioDaRede sistema="webposto" />} />
            <Route path="rede-as/:asRedeId" element={<RelatorioDaRede sistema="autosystem" />} />
          </Route>
          {/* Links antigos do hub "Relatórios Cliente" */}
          <Route path="/admin/relatorios-cliente" element={<RedirecionarRelatorioAntigo para="hub" />} />
          <Route path="/admin/relatorios-cliente/:clienteId" element={<RedirecionarRelatorioAntigo para="empresaHub" />} />
          <Route path="/admin/relatorios-cliente/:clienteId/:tipo" element={<RedirecionarRelatorioAntigo para="empresa" />} />
          <Route path="/admin/relatorios-cliente/rede/:chaveApiId/:tipo" element={<RedirecionarRelatorioAntigo para="rede" />} />
          <Route path="/admin/relatorios-cliente/rede-as/:asRedeId/:tipo" element={<RedirecionarRelatorioAntigo para="redeAs" />} />

          {/* BPO */}
          <Route path="/admin/bpo/conciliacao-caixas" element={<RequirePermissaoAdmin permissao="conciliacao_caixas"><BpoConciliacaoCaixas /></RequirePermissaoAdmin>} />
          <Route path="/admin/bpo/caixa-administrativo" element={<RequirePermissaoAdmin permissao="caixa_administrativo"><BpoCaixaAdministrativo /></RequirePermissaoAdmin>} />
          <Route path="/admin/bpo/alteracoes-caixas" element={<RequirePermissaoAdmin permissao="conciliacao_caixas"><BpoAlteracoesCaixas /></RequirePermissaoAdmin>} />

          {/* Relatórios de BI (Power BI) */}
          <Route path="/admin/relatorios-bi" element={<RequirePermissaoAdmin permissao="relatorios_bi"><CciRelatoriosBi /></RequirePermissaoAdmin>} />
          <Route path="/admin/contato" element={<Navigate to="/admin/configuracoes" replace />} />
          <Route path="/admin/configuracoes" element={<RequirePermissaoAdmin permissao="parametros"><AdminConfiguracoes /></RequirePermissaoAdmin>} />
          <Route path="/admin/uso-portal" element={<RequirePermissaoAdmin permissao="uso_portal"><CciUsoPortal /></RequirePermissaoAdmin>} />

          {/* Relatorios (kept for compatibility) */}
          <Route path="/admin/relatorios" element={<RequirePermissaoAdmin permissao="relatorios_cliente"><Relatorios /></RequirePermissaoAdmin>} />
        </Route>

        {/* Cliente Portal */}
        <Route path="/cliente/login" element={<ClienteLogin />} />
        <Route path="/cliente/criar-senha" element={<ClienteCriarSenha />} />
        <Route path="/redefinir-senha" element={<ClienteRedefinirSenha />} />
        <Route path="/cliente/redefinir-senha" element={<ClienteRedefinirSenha />} />

        {/* Cliente Webposto */}
        <Route element={<RequireCliente><ClienteLayout /></RequireCliente>}>
          <Route path="/cliente/webposto/dashboard" element={<RequireDashboardCliente><WpDashboard /></RequireDashboardCliente>} />
          <Route path="/cliente/webposto/dre" element={<RequirePermissaoCliente permissao="dre"><WpDRE /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/fluxo-caixa" element={<RequirePermissaoCliente permissao="fluxo_caixa"><WpFluxoCaixa /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/bpo" element={<Navigate to="/cliente/webposto/dashboard" replace />} />{/* Serviços BPO descontinuado (1.27.0) */}
          <Route path="/cliente/webposto/documentos" element={<RequirePermissaoCliente permissao="documentos"><WpDocumentos /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/financeiro" element={<Navigate to="/cliente/webposto/financeiro/contas-pagar" replace />} />
          <Route path="/cliente/webposto/financeiro/contas-pagar" element={<RequirePermissaoCliente permissao="financeiro"><WpContasPagar /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/financeiro/contas-receber" element={<RequirePermissaoCliente permissao="financeiro"><WpContasReceber /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/financeiro/notas-fiscais" element={<RequirePermissaoCliente permissao="notas_fiscais"><WpNotasFiscais /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/financeiro/notas-fiscais/:id" element={<RequirePermissaoCliente permissao="notas_fiscais"><WpNotaFiscalDetalhe /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/bpo/contas-pagar" element={<RequirePermissaoCliente permissao="bpo_contas_pagar"><ClienteBpoContasPagar /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/bpo/contas-receber" element={<RequirePermissaoCliente permissao="bpo_contas_receber"><ClienteBpoContasReceber /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/bpo/outras-contas" element={<RequirePermissaoCliente permissao="outras_contas"><WpOutrasContas /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/fechamento-caixa" element={<RequirePermissaoCliente permissao="fechamento_caixa"><ClienteFechamentoCaixa /></RequirePermissaoCliente>} />
          {/* Resumo de caixa (antigo) → Fechamento de caixa */}
          <Route path="/cliente/webposto/conferencia-recebimentos" element={<Navigate to="/cliente/webposto/fechamento-caixa" replace />} />
          <Route path="/cliente/webposto/sangrias" element={<RequirePermissaoCliente permissao={['sangrias', 'sangrias_consultar']}><WpSangrias /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/tarefas" element={<RequirePermissaoCliente permissao="tarefas"><ClienteTarefas /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/acessos" element={<RequirePermissaoCliente permissao="acessos"><ClienteAcessos /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/lmc" element={<RequirePermissaoCliente permissao="lmc"><WpLmc /></RequirePermissaoCliente>} />
          {/* Sem guarda de permissão: quem a CCI escolheu como destinatário chega aqui pelo
              aviso/notificação mesmo sem "Pendências" no menu — e aí só vê as destinadas a ele
              (pendenciasService.listarAbertasCliente). A permissão controla o item do menu. */}
          <Route path="/cliente/webposto/pendencias" element={<WpPendencias />} />
          <Route path="/cliente/autosystem/pendencias" element={<WpPendencias />} />
          <Route path="/cliente/webposto/usuarios" element={<RequirePermissaoCliente permissao="gerenciar_usuarios"><WpUsuarios /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/comercial" element={<Navigate to="/cliente/webposto/comercial/vendas" replace />} />
          <Route path="/cliente/webposto/comercial/vendas" element={<RequirePermissaoCliente permissao="comercial_vendas"><ErrorBoundary><WpComercialVendas /></ErrorBoundary></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/comercial/operacao" element={<RequirePermissaoCliente permissao="comercial_operacao"><WpComercialOperacao /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/comercial/produtividade" element={<RequirePermissaoCliente permissao="comercial_produtividade"><WpComercialProdutividade /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/comercial/estoques" element={<RequirePermissaoCliente permissao="comercial_estoques"><WpEstoques /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/configuracoes" element={<RequirePermissaoCliente permissao="configuracoes"><WpConfiguracoes /></RequirePermissaoCliente>} />
          <Route path="/cliente/webposto/relatorios-bi" element={<RequirePermissaoCliente permissao="relatorios_bi"><ClienteRelatoriosBi /></RequirePermissaoCliente>} />

          {/* Cliente Autosystem */}
          <Route path="/cliente/autosystem/dashboard" element={<RequireDashboardCliente><AsDashboard /></RequireDashboardCliente>} />
          <Route path="/cliente/autosystem/dre" element={<RequirePermissaoCliente permissao="dre"><AsDRE /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/compras" element={<RequirePermissaoCliente permissao="compras"><AsCompras /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/fluxo-caixa" element={<RequirePermissaoCliente permissao="fluxo_caixa"><AsFluxoCaixa /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/bpo" element={<Navigate to="/cliente/autosystem/dashboard" replace />} />{/* Serviços BPO descontinuado (1.27.0) */}
          <Route path="/cliente/autosystem/documentos" element={<RequirePermissaoCliente permissao="documentos"><AsDocumentos /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/financeiro" element={<Navigate to="/cliente/autosystem/financeiro/contas-pagar" replace />} />
          <Route path="/cliente/autosystem/financeiro/contas-pagar" element={<RequirePermissaoCliente permissao="financeiro"><AsContasPagar /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/financeiro/contas-receber" element={<RequirePermissaoCliente permissao="financeiro"><AsContasReceber /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/financeiro/notas-fiscais" element={<RequirePermissaoCliente permissao="notas_fiscais"><AsNotasFiscais /></RequirePermissaoCliente>} />
          {/* Detalhe reaproveita o componente do Webposto — é tipo-aware (session.tipoCliente) */}
          <Route path="/cliente/autosystem/financeiro/notas-fiscais/:id" element={<RequirePermissaoCliente permissao="notas_fiscais"><WpNotaFiscalDetalhe /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/fechamento-caixa" element={<RequirePermissaoCliente permissao="fechamento_caixa"><ClienteFechamentoCaixa /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/conferencia-recebimentos" element={<Navigate to="/cliente/autosystem/fechamento-caixa" replace />} />
          <Route path="/cliente/autosystem/sangrias" element={<RequirePermissaoCliente permissao={['sangrias', 'sangrias_consultar']}><AsSangrias /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/tarefas" element={<RequirePermissaoCliente permissao="tarefas"><ClienteTarefas /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/bpo/contas-pagar" element={<RequirePermissaoCliente permissao="bpo_contas_pagar"><ClienteBpoContasPagar /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/bpo/contas-receber" element={<RequirePermissaoCliente permissao="bpo_contas_receber"><ClienteBpoContasReceber /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/acessos" element={<RequirePermissaoCliente permissao="acessos"><ClienteAcessos /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/usuarios" element={<RequirePermissaoCliente permissao="gerenciar_usuarios"><AsUsuarios /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/comercial" element={<Navigate to="/cliente/autosystem/comercial/vendas" replace />} />
          <Route path="/cliente/autosystem/comercial/vendas" element={<RequirePermissaoCliente permissao="comercial_vendas"><AsComercialVendas /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/comercial/operacao" element={<RequirePermissaoCliente permissao="comercial_operacao"><AsComercialOperacao /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/comercial/produtividade" element={<RequirePermissaoCliente permissao="comercial_produtividade"><AsComercialProdutividade /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/comercial/estoques" element={<RequirePermissaoCliente permissao="comercial_estoques"><AsEstoques /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/relatorios-bi" element={<RequirePermissaoCliente permissao="relatorios_bi"><ClienteRelatoriosBi /></RequirePermissaoCliente>} />
          <Route path="/cliente/autosystem/configuracoes" element={<RequirePermissaoCliente permissao="configuracoes"><AsConfiguracoes /></RequirePermissaoCliente>} />
        </Route>

        {/* Legacy redirects: /cliente/X → /cliente/webposto/X (URL antiga) */}
        <Route path="/cliente/dashboard" element={<Navigate to="/cliente/webposto/dashboard" replace />} />
        <Route path="/cliente/dre" element={<Navigate to="/cliente/webposto/dre" replace />} />
        <Route path="/cliente/fluxo-caixa" element={<Navigate to="/cliente/webposto/fluxo-caixa" replace />} />
        <Route path="/cliente/bpo" element={<Navigate to="/cliente/webposto/bpo" replace />} />
        <Route path="/cliente/documentos" element={<Navigate to="/cliente/webposto/documentos" replace />} />
        <Route path="/cliente/financeiro/contas-pagar" element={<Navigate to="/cliente/webposto/financeiro/contas-pagar" replace />} />
        <Route path="/cliente/financeiro/contas-receber" element={<Navigate to="/cliente/webposto/financeiro/contas-receber" replace />} />
        <Route path="/cliente/sangrias" element={<Navigate to="/cliente/webposto/sangrias" replace />} />
        <Route path="/cliente/usuarios" element={<Navigate to="/cliente/webposto/usuarios" replace />} />
        <Route path="/cliente/comercial/vendas" element={<Navigate to="/cliente/webposto/comercial/vendas" replace />} />
        <Route path="/cliente/comercial/operacao" element={<Navigate to="/cliente/webposto/comercial/operacao" replace />} />
        <Route path="/cliente/comercial/produtividade" element={<Navigate to="/cliente/webposto/comercial/produtividade" replace />} />

        {/* Modo Tela Cheia — aba nova, sem layout (100% da tela) */}
        <Route path="/tela-cheia/dre/rede-as/:asRedeId" element={<RequirePermissaoAdmin permissao="relatorios_cliente"><RelatorioDREAsRede telaCheia /></RequirePermissaoAdmin>} />
        <Route path="/tela-cheia/cliente/dre" element={<RequirePermissaoCliente permissao="dre"><AsDRE telaCheia /></RequirePermissaoCliente>} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {/* Toast "Nova versão disponível" (PWA) — dentro do Router pra ocultar
          em login, página inicial, BPO e política de privacidade. */}
      <NovaVersaoToast />
    </BrowserRouter>
  );
}
