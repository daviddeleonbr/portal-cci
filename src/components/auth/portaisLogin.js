// Textos e vitrine de cada portal nas telas de entrada (login, criar e redefinir
// senha). Só dados — o visual fica em PecasLogin.jsx. As miniaturas da vitrine são
// ilustrativas (nenhum dado real).
export const PORTAIS = {
  admin: {
    marca: 'CCI Admin',
    selo: 'Portal Administrativo',
    titulo: 'Bem-vindo de volta',
    texto: 'Acesse o portal administrativo da CCI Consultoria.',
    vitrine: 'direita',
    outro: { pergunta: 'É cliente?', rotulo: 'Acessar Portal do Cliente', href: '/cliente/login' },
    reset: {
      explicacao: 'Vamos gerar um link de redefinição com validade de 1 hora. O link funciona para o seu portal (Admin ou Cliente) automaticamente.',
      semEnvio: 'O envio automático por e-mail não está ativo no momento — copie e abra a URL acima para redefinir a senha.',
    },
    slides: [
      {
        sobre: 'Operação',
        titulo: 'O BPO de todas as redes em um só lugar',
        texto: 'Tarefas, rotinas e validações de cada posto: quem está fazendo, o que venceu e o que espera a CCI.',
        selo: { valor: '92%', rotulo: 'no prazo' },
        mock: {
          tipo: 'lista', titulo: 'Tarefas de hoje',
          itens: [
            { r: 'Conciliação de caixas', d: 'Posto Centro · 1º turno', chip: 'Concluída', tom: 'ok' },
            { r: 'LMC — Medição de tanques', d: 'Posto Avenida', chip: 'Aguardando validação', tom: 'info' },
            { r: 'Contas a pagar do dia', d: 'Rede Litoral', chip: 'Em andamento', tom: 'neutro' },
            { r: 'Manifestação de notas', d: 'Posto Rodovia', chip: 'Atrasada', tom: 'alerta' },
          ],
        },
      },
      {
        sobre: 'Financeiro',
        titulo: 'Pagamentos e caixas conferidos, dia a dia',
        texto: 'Agenda de pagamentos de cada rede, conciliação dos caixas e o que ainda falta autorizar no banco.',
        selo: { valor: '18', rotulo: 'títulos hoje' },
        mock: { tipo: 'barras', titulo: 'Pagamentos da semana', valor: 'R$ 148,2 mil', delta: '3 redes', barras: [42, 66, 30, 84, 56, 22, 72] },
      },
      {
        sobre: 'Consultoria',
        titulo: 'DRE e fluxo de caixa prontos para a conversa',
        texto: 'Máscaras, mapeamentos e análise com IA para explicar o resultado de cada rede com clareza.',
        selo: { valor: 'IA', rotulo: 'análise do mês' },
        mock: {
          tipo: 'linhas', titulo: 'DRE · mês atual',
          linhas: [
            { r: 'Receita líquida', v: '100%', p: 100 },
            { r: 'Custo das vendas', v: '82%', p: 82 },
            { r: 'Lucro bruto', v: '18%', p: 18, forte: true },
            { r: 'Despesas', v: '11%', p: 11 },
            { r: 'Resultado', v: '7%', p: 7, forte: true },
          ],
        },
      },
    ],
  },
  cliente: {
    marca: 'CCI',
    selo: 'Portal do Cliente',
    titulo: 'Acesse sua conta',
    texto: 'Relatórios, serviços de BPO e documentos do seu posto em um só lugar.',
    vitrine: 'esquerda',
    outro: { pergunta: 'Acesso administrativo?', rotulo: 'Ir para Admin', href: '/admin' },
    reset: {
      explicacao: 'Vamos gerar um link de redefinição com validade de 1 hora. A redefinição só é permitida para usuários cliente ativos.',
      semEnvio: 'O envio automático por e-mail não está ativo no momento — copie o link e repasse pelo canal apropriado.',
    },
    slides: [
      {
        sobre: 'Resultado',
        titulo: 'Seu resultado, claro e em dia',
        texto: 'DRE e fluxo de caixa do seu posto, por empresa ou da rede inteira, sem planilha.',
        selo: { valor: '7%', rotulo: 'resultado do mês' },
        mock: {
          tipo: 'linhas', titulo: 'DRE · mês atual',
          linhas: [
            { r: 'Receita líquida', v: '100%', p: 100 },
            { r: 'Custo das vendas', v: '82%', p: 82 },
            { r: 'Lucro bruto', v: '18%', p: 18, forte: true },
            { r: 'Despesas', v: '11%', p: 11 },
            { r: 'Resultado', v: '7%', p: 7, forte: true },
          ],
        },
      },
      {
        sobre: 'Comercial',
        titulo: 'Vendas e margem de cada posto',
        texto: 'Combustíveis, automotivos e conveniência lado a lado, com a projeção de fechamento do mês.',
        selo: { valor: '+11%', rotulo: 'vs ano anterior' },
        mock: { tipo: 'barras', titulo: 'Lucro bruto do mês', valor: 'R$ 380 mil', delta: '4 postos', barras: [38, 52, 47, 63, 58, 71, 88] },
      },
      {
        sobre: 'BPO',
        titulo: 'O dia a dia do posto organizado',
        texto: 'Sangrias, notas, contas e tarefas num só lugar — com a CCI acompanhando junto.',
        selo: { valor: '3', rotulo: 'tarefas para hoje' },
        mock: {
          tipo: 'lista', titulo: 'Minhas tarefas',
          itens: [
            { r: 'Fechamento de caixa', d: 'Hoje · até 18:00', chip: 'A fazer', tom: 'neutro' },
            { r: 'Conferência de sangrias', d: '1º turno', chip: 'Concluída', tom: 'ok' },
            { r: 'Notas fiscais recebidas', d: '2 aguardando', chip: 'Pendente', tom: 'info' },
            { r: 'Medição de tanques (LMC)', d: 'Ontem', chip: 'Validada', tom: 'ok' },
          ],
        },
      },
    ],
  },
};
