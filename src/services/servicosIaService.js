// "Gerar com IA" no cadastro de Serviços oferecidos: a partir de uma descrição
// livre do serviço, a IA sugere o NOME e um DETALHAMENTO organizado no formato
// que o DescricaoEstruturada entende (títulos, seções "1. Nome", itens
// "Termo: explicação", linha em branco separa blocos). Usa o ia-proxy
// (modelo/chave da config admin), como os demais recursos de IA.

import { chamarClaudeAPI } from './iaSharedHelpers';

const SYSTEM = `Você redige o catálogo de serviços de uma consultoria de BPO financeiro e contábil para redes de postos de combustíveis (CCI). O texto aparece na proposta comercial e no contrato do cliente.

A partir da descrição informal do serviço, devolva:
- "nome": nome curto e profissional do serviço (até ~60 caracteres), sem ponto final. Preserve exclusões/limitações relevantes que a descrição trouxer (ex.: "exceto mercadorias para revenda").
- "descricao": detalhamento organizado, em português do Brasil, escrito de forma clara para o cliente.

Formato OBRIGATÓRIO do "descricao" (texto puro com quebras de linha "\\n"; é convertido em layout automaticamente):
- Linha curta SEM pontuação final = título de bloco (ex.: "Escopo do serviço").
- "1. Nome da seção" = seção numerada (use quando houver frentes de trabalho distintas).
- Cada linha seguinte = um item; termine itens com ";" e o último do bloco com ".".
- "Termo: explicação" destaca o termo (use para itens com rótulo).
- Linha em branco separa blocos.
- "**texto**" deixa em negrito (use com moderação).
- Sem markdown além disso: nada de "#", "-", "*" no início das linhas, nada de tabelas.

Conteúdo:
- Estruture em 2 a 4 blocos, por exemplo: "Escopo do serviço", "Como é executado", "Entregas", "Não inclui" (este último só se a descrição trouxer exclusões ou limites — deixe-os explícitos).
- Seja fiel à descrição: não invente prazos, valores, quantidades, sistemas ou obrigações que não foram mencionados, nem acrescente atividades novas ao escopo. Você pode desdobrar em itens o que já está dito, mas o escopo final deve ser o mesmo da descrição.
- Itens curtos (uma linha cada).

Redação (o mais importante):
- REESCREVA tudo com suas próprias palavras. Não copie frases nem a estrutura do texto recebido, e não reaproveite o primeiro trecho acrescentando itens: o texto recebido é só a fonte do CONTEÚDO, não da redação.
- Linguagem corporativa e profissional, como num catálogo de serviços de uma consultoria: verbos no substantivo ou no infinitivo de forma consistente ("Conferência diária...", "Conciliação de...", "Elaboração de..."), vocabulário técnico de finanças e contabilidade ("escrituração", "conciliação", "apuração", "tempestividade", "rastreabilidade", "competência"), sem coloquialismos ("a gente", "pra", "dar uma olhada").
- Frases enxutas e precisas; elimine repetições, redundâncias e termos vagos ("realização de", "fazer", "verificar se está certo").
- Destaque o valor para o cliente (controle, conformidade, segurança da informação, visão gerencial) sem promessas exageradas nem adjetivos vazios.
- Padronize grafia, siglas (NF-e, DANFE, LMC, DRE, PIX) e maiúsculas; termine itens com ";" e o último de cada bloco com ".".
- O nome também deve soar corporativo e claro (ex.: "Conciliação Bancária", "Gestão de Contas a Pagar").

Responda SOMENTE com JSON válido: {"nome": "...", "descricao": "..."}`;

export async function gerarServicoComIA({ texto, categoria, nomeAtual } = {}) {
  const t = String(texto || '').trim();
  if (!t) throw new Error('Descreva o serviço para a IA gerar o nome e o detalhamento.');
  const user = [
    categoria ? `Categoria do serviço: ${categoria}` : null,
    nomeAtual?.trim() ? `Nome provisório: ${nomeAtual.trim()}` : null,
    `Descrição atual do serviço (fonte do conteúdo — reescreva por completo em linguagem corporativa):\n${t}`,
  ].filter(Boolean).join('\n\n');

  const { insights } = await chamarClaudeAPI({ system: SYSTEM, user, maxTokens: 4000, adaptiveThinking: false });
  const nome = String(insights?.nome || '').trim();
  const descricao = String(insights?.descricao || '').replace(/\r\n/g, '\n').trim();
  if (!nome && !descricao) throw new Error('A IA não retornou nome nem detalhamento. Tente descrever com mais detalhes.');
  return { nome, descricao };
}
