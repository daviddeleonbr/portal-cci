import { Suspense } from 'react';
import { lazyComRetry } from './lib/lazyComRetry';
import CarregandoPagina from './components/ui/CarregandoPagina';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import NovaVersaoToast from './components/ui/NovaVersaoToast';
import ManifestoPortal from './components/layout/ManifestoPortal';

// Landing
import LandingPage from './pages/LandingPage';
const LandingVisor360 = lazyComRetry(() => import('./pages/LandingVisor360'));
const LandingBpoFinanceiro = lazyComRetry(() => import('./pages/LandingBpoFinanceiro'));
const PoliticaPrivacidade = lazyComRetry(() => import('./pages/PoliticaPrivacidade'));
// Landing de campanha pesada em animação: carrega sob demanda (não entra no bundle do portal)
const LandingBpoPostos = lazyComRetry(() => import('./pages/LandingBpoPostos'));
const PropostaPublica = lazyComRetry(() => import('./pages/PropostaPublica'));
// import SolicitarOrcamento from './pages/SolicitarOrcamento'; // INATIVO — uso futuro

// Admin
const AppLayout = lazyComRetry(() => import('./components/layout/AppLayout'));
const Login = lazyComRetry(() => import('./pages/Login'));
const Dashboard = lazyComRetry(() => import('./pages/Dashboard'));
const Financeiro = lazyComRetry(() => import('./pages/Financeiro'));
const Cadastros = lazyComRetry(() => import('./pages/Cadastros'));
const Contratos = lazyComRetry(() => import('./pages/Contratos'));
const AdminCobrancaBpo = lazyComRetry(() => import('./pages/AdminCobrancaBpo'));
const NotasFiscais = lazyComRetry(() => import('./pages/NotasFiscais'));
const Boletos = lazyComRetry(() => import('./pages/Boletos'));
const Clientes = lazyComRetry(() => import('./pages/Clientes'));
const Relatorios = lazyComRetry(() => import('./pages/Relatorios'));
const Parametros = lazyComRetry(() => import('./pages/Parametros'));
const Parametrizacoes = lazyComRetry(() => import('./pages/Parametrizacoes'));
const Mapeamento = lazyComRetry(() => import('./pages/Mapeamento'));
const ContasAnalise = lazyComRetry(() => import('./pages/ContasAnalise'));
const ParametrizacoesFluxo = lazyComRetry(() => import('./pages/ParametrizacoesFluxo'));
const Colaboradores = lazyComRetry(() => import('./pages/Colaboradores'));
const RelatorioDREAsRede = lazyComRetry(() => import('./pages/RelatorioDREAsRede'));
const RelatoriosConsultoria = lazyComRetry(() => import('./pages/RelatoriosConsultoria'));
const RedirecionarRelatorioAntigo = lazyComRetry(() => import('./pages/RelatoriosConsultoria').then(mod => ({ default: mod.RedirecionarRelatorioAntigo })));
const RelatorioDaEmpresa = lazyComRetry(() => import('./pages/RelatoriosConsultoria').then(mod => ({ default: mod.RelatorioDaEmpresa })));
const RelatorioDaRede = lazyComRetry(() => import('./pages/RelatoriosConsultoria').then(mod => ({ default: mod.RelatorioDaRede })));
const CciPlanoContas = lazyComRetry(() => import('./pages/CciPlanoContas'));
const CciFornecedores = lazyComRetry(() => import('./pages/CciFornecedores'));
const CciContasPagar = lazyComRetry(() => import('./pages/CciContasPagar'));
const CciMotivos = lazyComRetry(() => import('./pages/CciMotivos'));
const CciUsuarios = lazyComRetry(() => import('./pages/CciUsuarios'));
const BpoConciliacaoCaixas = lazyComRetry(() => import('./pages/BpoConciliacaoCaixas'));
const ConsultoriaAnaliseCartoes = lazyComRetry(() => import('./pages/ConsultoriaAnaliseCartoes'));
const BpoCaixaAdministrativo = lazyComRetry(() => import('./pages/BpoCaixaAdministrativo'));
const BpoAlteracoesCaixas = lazyComRetry(() => import('./pages/BpoAlteracoesCaixas'));
const CciRelatoriosBi = lazyComRetry(() => import('./pages/CciRelatoriosBi'));
const CciUsoPortal = lazyComRetry(() => import('./pages/CciUsoPortal'));
const CciUsoQuality = lazyComRetry(() => import('./pages/CciUsoQuality'));
const AdminConfiguracoes = lazyComRetry(() => import('./pages/AdminConfiguracoes'));

// Cliente
const ClienteLayout = lazyComRetry(() => import('./components/layout/cliente/ClienteLayout'));
const ClienteLogin = lazyComRetry(() => import('./pages/cliente/ClienteLogin'));
const ClienteRedefinirSenha = lazyComRetry(() => import('./pages/cliente/ClienteRedefinirSenha'));
const ClienteCriarSenha = lazyComRetry(() => import('./pages/cliente/ClienteCriarSenha'));
// Cliente Webposto
const WpDashboard = lazyComRetry(() => import('./pages/cliente/webposto/ClienteDashboard'));
const WpDRE = lazyComRetry(() => import('./pages/cliente/webposto/ClienteDRE'));
const WpFluxoCaixa = lazyComRetry(() => import('./pages/cliente/webposto/ClienteFluxoCaixa'));
const WpDocumentos = lazyComRetry(() => import('./pages/cliente/webposto/ClienteDocumentos'));
const WpContasPagar = lazyComRetry(() => import('./pages/cliente/webposto/ClienteContasPagar'));
const WpContasReceber = lazyComRetry(() => import('./pages/cliente/webposto/ClienteContasReceber'));
const WpSangrias = lazyComRetry(() => import('./pages/cliente/webposto/ClienteSangrias'));
const ClienteFechamentoCaixa = lazyComRetry(() => import('./pages/cliente/ClienteFechamentoCaixa'));
const WpUsuarios = lazyComRetry(() => import('./pages/cliente/webposto/ClienteUsuarios'));
const WpComercialVendas = lazyComRetry(() => import('./pages/cliente/webposto/ClienteComercialVendas'));
const WpPendencias = lazyComRetry(() => import('./pages/cliente/webposto/ClientePendencias'));
const WpComercialOperacao = lazyComRetry(() => import('./pages/cliente/webposto/ClienteComercialOperacao'));
const WpComercialProdutividade = lazyComRetry(() => import('./pages/cliente/webposto/ClienteComercialProdutividade'));
const WpEstoques = lazyComRetry(() => import('./pages/cliente/webposto/ClienteEstoques'));
const WpNotasFiscais = lazyComRetry(() => import('./pages/cliente/webposto/ClienteNotasFiscais'));
const WpNotaFiscalDetalhe = lazyComRetry(() => import('./pages/cliente/webposto/ClienteNotaFiscalDetalhe'));
const AdminNfManifestacao = lazyComRetry(() => import('./pages/AdminNfManifestacao'));
const AdminNfManifestacaoDetalhe = lazyComRetry(() => import('./pages/AdminNfManifestacaoDetalhe'));
const WpOutrasContas = lazyComRetry(() => import('./pages/cliente/webposto/ClienteOutrasContas'));
const AdminOutrasContas = lazyComRetry(() => import('./pages/AdminOutrasContas'));
const AdminWebpostoSync = lazyComRetry(() => import('./pages/AdminWebpostoSync'));
const AdminPortalDemo = lazyComRetry(() => import('./pages/AdminPortalDemo'));
const AdminPendencias = lazyComRetry(() => import('./pages/AdminPendencias'));
const AdminExportacaoContabil = lazyComRetry(() => import('./pages/AdminExportacaoContabil'));
// import AdminOrcamentoSolicitacoes from './pages/AdminOrcamentoSolicitacoes'; // INATIVO — uso futuro
const WpConfiguracoes = lazyComRetry(() => import('./pages/cliente/webposto/ClienteConfiguracoes'));
const ClienteRelatoriosBi = lazyComRetry(() => import('./pages/cliente/webposto/ClienteRelatoriosBi'));
// Cliente Autosystem (esqueletos — implementados página a página)
const AsDashboard = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteDashboard'));
const AsDRE = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteDRE'));
const AsCompras = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteCompras'));
const AsFluxoCaixa = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteFluxoCaixa'));
const AsDocumentos = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteDocumentos'));
const AsContasPagar = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteContasPagar'));
const AsContasReceber = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteContasReceber'));
const AsNotasFiscais = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteNotasFiscais'));
const AsSangrias = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteSangrias'));
const ClienteTarefas = lazyComRetry(() => import('./pages/cliente/ClienteTarefas'));
const AdminTarefas = lazyComRetry(() => import('./pages/AdminTarefas'));
const ClienteAcessos = lazyComRetry(() => import('./pages/cliente/ClienteAcessos'));
const ClienteBpoContasPagar = lazyComRetry(() => import('./pages/cliente/ClienteBpoContasPagar'));
const ClienteBpoContasReceber = lazyComRetry(() => import('./pages/cliente/ClienteBpoContasReceber'));
const BpoContasPagar = lazyComRetry(() => import('./pages/BpoContasPagar'));
const BpoContasReceber = lazyComRetry(() => import('./pages/BpoContasReceber'));
const AdminAcessos = lazyComRetry(() => import('./pages/AdminAcessos'));
const AdminLmc = lazyComRetry(() => import('./pages/AdminLmc'));
const WpLmc = lazyComRetry(() => import('./pages/cliente/webposto/ClienteLmc'));
const AsUsuarios = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteUsuarios'));
const AsComercialVendas = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteComercialVendas'));
const AsComercialOperacao = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteComercialOperacao'));
const AsComercialProdutividade = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteComercialProdutividade'));
const AsEstoques = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteEstoques'));
const AsConfiguracoes = lazyComRetry(() => import('./pages/cliente/autosystem/ClienteConfiguracoes'));

// Auth
import { RequireAdmin, RequireNivelAdmin, RequirePermissaoAdmin, RequireDashboardAdmin, RequireCliente, RequirePermissaoCliente, RequireDashboardCliente } from './components/auth/RequireAuth';
import ErrorBoundary from './components/ui/ErrorBoundary';

export default function App() {
  return (
    <BrowserRouter>
      <ManifestoPortal />
      {/* Páginas carregam sob demanda (lazyComRetry). Este Suspense cobre a
          troca de LAYOUT (ex.: login → portal); dentro do AppLayout/ClienteLayout
          há outro em volta do <Outlet>, pra o menu não sumir ao trocar de página. */}
      <Suspense fallback={<CarregandoPagina />}>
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
        {/* A tela de escolha do portal saiu: a escolha é feita no "Acessar portal" do site (MenuAcessarPortal) */}
        <Route path="/portais" element={<Navigate to="/" replace />} />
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
          {/* Cobrança do BPO — demonstrativo mensal por empresa (migration 272) */}
          <Route path="/admin/cobranca-bpo" element={<RequirePermissaoAdmin permissao="contratos"><AdminCobrancaBpo /></RequirePermissaoAdmin>} />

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
          <Route path="/admin/uso-quality" element={<RequirePermissaoAdmin permissao="parametros"><CciUsoQuality /></RequirePermissaoAdmin>} />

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
          <Route path="/cliente/webposto/caixa-administrativo" element={<RequirePermissaoCliente permissao="caixa_administrativo"><BpoCaixaAdministrativo portal="cliente" /></RequirePermissaoCliente>} />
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
      </Suspense>
      {/* Toast "Nova versão disponível" (PWA) — dentro do Router pra ocultar
          em login, página inicial, BPO e política de privacidade. */}
      <NovaVersaoToast />
    </BrowserRouter>
  );
}
