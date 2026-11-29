// Chat de IA da DRE (só admin) — configuração do ChatRelatorioIa.
// Conversa sobre a DRE JÁ MONTADA; ferramentas e prompt em dreChatIaService.

import ChatRelatorioIa from '../ia/ChatRelatorioIa';
import { montarSnapshotDre, montarSystem, perguntar } from '../../services/dreChatIaService';

const CONFIG = {
  nomeAssistente: 'Assistente da DRE',
  rotuloBotao: 'Pergunte à DRE',
  tituloBotao: 'Converse com a IA sobre esta DRE',
  oQueLi: 'a DRE que você montou',
  placeholder: 'Pergunte sobre a DRE ou peça um relatório…',
  rodape: 'A IA usa só os dados da DRE montada na tela. Confira os números antes de enviar ao cliente.',
  avisoMudou: 'Os dados da DRE mudaram — comecei uma conversa nova com os números atualizados.',
  sugestoesEmpresa: [
    'Resuma a DRE do período em poucas linhas',
    'Como evoluiu a margem bruta mês a mês e contra o ano anterior?',
    'Quais despesas mais cresceram no período?',
    'Compare o CMV e as vendas de combustível com o mesmo período do ano passado',
    'Gere um PDF com a análise da DRE para o proprietário',
  ],
  sugestoesRede: [
    'Qual empresa tem a melhor e a pior margem líquida?',
    'Compare as despesas operacionais das empresas da rede',
    'Como evoluiu o resultado da rede mês a mês e contra o ano anterior?',
    'Quais foram as 10 maiores despesas do período?',
    'Exporte em Excel a DRE por empresa',
  ],
  rotulosFerramenta: {
    buscar_lancamentos: 'Consultando lançamentos',
    evolucao_linhas: 'Comparando os períodos',
    dre_da_empresa: 'Abrindo a DRE da empresa',
    comparar_empresas: 'Comparando as empresas',
    gerar_relatorio: 'Montando o relatório',
  },
  montarSystem: (ctx) => montarSystem(montarSnapshotDre(ctx)),
  perguntar,
};

export default function ChatDreIa({ contexto, disponivel }) {
  return <ChatRelatorioIa contexto={contexto} disponivel={disponivel} config={CONFIG} />;
}
