// Chat de IA do Fluxo de Caixa (só admin) — configuração do ChatRelatorioIa.
// Conversa sobre o fluxo JÁ MONTADO; ferramentas e prompt em fluxoChatIaService.

import ChatRelatorioIa from '../ia/ChatRelatorioIa';
import { montarSnapshotFluxo, montarSystem, perguntar } from '../../services/fluxoChatIaService';

const CONFIG = {
  nomeAssistente: 'Assistente do Fluxo',
  rotuloBotao: 'Pergunte ao fluxo',
  tituloBotao: 'Converse com a IA sobre este fluxo',
  oQueLi: 'o fluxo que você montou',
  placeholder: 'Pergunte sobre o fluxo ou peça um relatório…',
  rodape: 'A IA usa só os dados do fluxo montado na tela. Confira os números antes de enviar ao cliente.',
  avisoMudou: 'Os dados do fluxo mudaram — comecei uma conversa nova com os números atualizados.',
  sugestoesEmpresa: [
    'Resuma o fluxo do período em poucas linhas',
    'Por que o caixa caiu no último mês?',
    'Quais foram as 10 maiores saídas do período?',
    'Gere um PDF com a análise do fluxo para o proprietário',
    'Exporte em Excel o fluxo mês a mês com as contas',
  ],
  sugestoesRede: [
    'Qual empresa mais puxou o caixa da rede para baixo?',
    'Compare as empresas da rede mês a mês',
    'Quais foram as 10 maiores saídas do período?',
    'Gere um PDF com a análise do fluxo da rede',
    'Exporte em Excel os lançamentos de fornecedores',
  ],
  rotulosFerramenta: {
    buscar_lancamentos: 'Consultando lançamentos',
    fluxo_da_empresa: 'Abrindo o fluxo da empresa',
    transferencias_entre_empresas: 'Conferindo transferências entre empresas',
    gerar_relatorio: 'Montando o relatório',
  },
  montarSystem: (ctx) => montarSystem(montarSnapshotFluxo(ctx)),
  perguntar,
};

export default function ChatFluxoIa({ contexto, disponivel }) {
  return <ChatRelatorioIa contexto={contexto} disponivel={disponivel} config={CONFIG} />;
}
