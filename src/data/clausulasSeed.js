// Catálogo PADRÃO de cláusulas contratuais — semente do banco (cci_clausulas).
//
// É a fonte inicial que clausulasService.seedSeVazio() insere na tabela e que
// a tela admin pode "restaurar". Depois de semeadas, as cláusulas são editáveis
// pelo admin (banco), e ESTE arquivo deixa de ser a verdade em runtime.
// Mudou aqui? Espelhe numa migration (ver 243_contratos_estrutura_mercado.sql).
//
// Cada cláusula tem:
//   chave (estável), titulo, tipo, obrigatoria, condicao, ordem, variaveis[],
//   revisar_juridico, corpo (blocos: subtitulo|paragrafo|lista|tabela).
//
// ESTRUTURA (padrão de mercado): o CORPO do contrato traz só as regras jurídicas
// e comerciais, iguais para todo cliente. O que varia por cliente vai em anexo:
//   Anexo I  — Descrição dos Serviços: o escopo de cada serviço (descrição do
//              item) + as "condições específicas" dele (cláusulas tipo 'servico'
//              com condicao.modo 'servico', que o motor tira do corpo).
//   Anexo II — Quadro de Preços (montado dos itens).
// Nada de texto comercial (apresentação, benefícios) — contrato obriga, não vende.
//
// REGRA DE SEGURANÇA JURÍDICA: os textos abaixo são MODELOS. Valores comerciais
// (vigência, reajuste, foro, pagamento) entram por VARIÁVEIS preenchidas a partir
// da config do admin. As cláusulas cujo teor depende de definição jurídica levam
// `revisar_juridico: true` (gera aviso na pré-visualização, não bloqueia).

const p = (texto) => ({ tipo: 'paragrafo', texto });
const sub = (texto) => ({ tipo: 'subtitulo', texto });
const lista = (itens) => ({ tipo: 'lista', itens });

// Condições específicas de um serviço (Anexo I).
const servico = (chave, titulo, ordem, itens) => ({
  chave, titulo, tipo: 'servico', obrigatoria: false,
  condicao: { modo: 'servico', valor: chave }, ordem, revisar_juridico: false, variaveis: [],
  corpo: [lista(itens)],
});

export const CLAUSULAS_SEED = [
  // ═══════════════════════════════════════════════════════════
  // OBJETO
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_objeto',
    titulo: 'Do Objeto',
    tipo: 'objeto',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 10,
    revisar_juridico: false,
    // {{contrato.natureza}} segue o TIPO do contrato (BPO | Consultoria).
    variaveis: ['contrato.natureza', 'servicos'],
    corpo: [
      p('O presente contrato tem por objeto a prestação, pela CONTRATADA à CONTRATANTE, dos serviços de ' +
        '{{contrato.natureza}} a seguir relacionados: {{servicos}}.'),
      p('O escopo, a forma de execução e os limites de cada serviço estão descritos no Anexo I — Descrição ' +
        'dos Serviços, e os preços, no Anexo II — Quadro de Preços, que integram este contrato para todos os fins.'),
      p('Atividades não descritas no Anexo I não integram o objeto deste contrato e somente serão executadas ' +
        'na forma da cláusula que trata dos serviços adicionais.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // FORMA DE EXECUÇÃO E PRAZOS
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_prazos_entregas',
    titulo: 'Da Forma de Execução e dos Prazos',
    tipo: 'geral',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 20,
    revisar_juridico: false,
    variaveis: ['entregas.diaEnvioDocumentos', 'entregas.prazoRetorno'],
    corpo: [
      sub('Canais e envio de documentos'),
      p('Os documentos, informações e solicitações relativos aos serviços serão trocados pelos canais definidos ' +
        'entre as partes, como e-mail, aplicativo de mensagens ou sistema disponibilizado pela CONTRATADA. A ' +
        'CONTRATANTE encaminhará os documentos à medida que forem emitidos ou recebidos e, em qualquer caso, os ' +
        'relativos a cada mês até o dia {{entregas.diaEnvioDocumentos}} do mês subsequente.'),
      sub('Retorno de dúvidas e inconsistências'),
      p('As partes deverão responder uma à outra, pelos canais definidos entre elas, no prazo máximo de ' +
        '{{entregas.prazoRetorno}}, contado do envio da comunicação: a CONTRATANTE, quanto às dúvidas e às ' +
        'inconsistências identificadas e comunicadas pela CONTRATADA; e a CONTRATADA, quanto às dúvidas ' +
        'apresentadas pela CONTRATANTE.'),
      sub('Prorrogação de prazos'),
      p('Os prazos a cargo da CONTRATADA pressupõem o recebimento completo e tempestivo dos documentos, ' +
        'informações, acessos e retornos de responsabilidade da CONTRATANTE. O atraso ou a incompletude desses ' +
        'elementos prorroga, na mesma proporção, os prazos de execução e de entrega deles dependentes, sem que ' +
        'isso caracterize descumprimento contratual pela CONTRATADA.'),
    ],
  },

  // Entrega de DRE e Fluxo de Caixa: só quando há serviço de CONSULTORIA (é
  // ela que entrega os relatórios). Contrato só de BPO não promete DRE/Fluxo.
  // Fica no corpo (modo 'categoria'), não no Anexo I.
  {
    chave: 'consultoria_entrega_relatorios',
    titulo: 'Da Entrega dos Relatórios Gerenciais',
    tipo: 'servico',
    obrigatoria: false,
    condicao: { modo: 'categoria', valor: 'consultoria' },
    ordem: 25,
    revisar_juridico: false,
    variaveis: ['entregas.diaRelatorios'],
    corpo: [
      sub('Entrega dos relatórios mensais'),
      p('A CONTRATADA entregará os relatórios mensais de Demonstração do Resultado do Exercício (DRE) e de ' +
        'Fluxo de Caixa até o dia {{entregas.diaRelatorios}} do mês subsequente ao da competência a que se referem.'),
      p('A entrega dos relatórios de DRE e de Fluxo de Caixa no prazo acima está condicionada à execução prévia, ' +
        'completa e tempestiva, pela equipe da CONTRATANTE, dos trabalhos sob sua responsabilidade, tais como o ' +
        'envio de documentos, os lançamentos, os fechamentos de caixa e o retorno às pendências apontadas. Não ' +
        'executados esses trabalhos no tempo devido, o prazo de entrega fica prorrogado pelo mesmo período do ' +
        'atraso, sem que isso caracterize descumprimento contratual pela CONTRATADA.'),
      sub('Acompanhamento do Fluxo de Caixa'),
      p('O acompanhamento do Fluxo de Caixa somente poderá ser realizado mediante a realização correta e ' +
        'tempestiva dos lançamentos e das conciliações. A CONTRATADA não responde por divergências, atrasos ou ' +
        'imprecisões do Fluxo de Caixa decorrentes de lançamentos ou conciliações não realizados, incompletos ou ' +
        'incorretos sob a responsabilidade da CONTRATANTE.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // OBRIGAÇÕES DAS PARTES
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_obrigacoes_contratada',
    titulo: 'Das Obrigações da Contratada',
    tipo: 'geral',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 30,
    revisar_juridico: false,
    variaveis: [],
    corpo: [
      p('São obrigações da CONTRATADA:'),
      lista([
        'Executar os serviços descritos no Anexo I com diligência, tempestividade e de acordo com as boas práticas profissionais;',
        'Manter equipe qualificada e em número compatível com a execução dos serviços, sob sua exclusiva direção e responsabilidade;',
        'Utilizar os acessos e as credenciais fornecidos pela CONTRATANTE exclusivamente para a execução deste contrato;',
        'Comunicar tempestivamente as pendências, divergências e informações necessárias à execução dos serviços;',
        'Prestar contas e entregar os relatórios previstos no Anexo I.',
      ]),
    ],
  },
  {
    chave: 'geral_obrigacoes_contratante',
    titulo: 'Das Obrigações da Contratante',
    tipo: 'geral',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 31,
    revisar_juridico: false,
    variaveis: [],
    corpo: [
      p('São obrigações da CONTRATANTE:'),
      lista([
        'Fornecer, de forma completa e tempestiva, os documentos, informações e acessos necessários à execução dos serviços, nos prazos deste contrato;',
        'Responsabilizar-se pela veracidade, integridade e legitimidade dos documentos e informações fornecidos;',
        'Responder às pendências e solicitações apontadas pela CONTRATADA no prazo previsto neste contrato;',
        'Aprovar e efetivar os pagamentos, transferências e demais movimentações financeiras, atos de sua exclusiva competência;',
        'Manter seus dados cadastrais atualizados e comunicar de imediato à CONTRATADA a revogação de poderes ou acessos de seus prepostos;',
        'Cumprir as condições de pagamento pactuadas.',
      ]),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // ACESSOS E CREDENCIAIS
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_acessos',
    titulo: 'Dos Acessos, Credenciais e Certificados',
    tipo: 'juridica',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 35,
    revisar_juridico: false,
    variaveis: [],
    corpo: [
      p('Para a execução dos serviços, a CONTRATANTE poderá conceder à CONTRATADA acesso a sistemas de gestão, ' +
        'internet banking, portais de adquirentes e de órgãos públicos, bem como o uso de certificado digital, ' +
        'sempre com o perfil mínimo necessário às atividades contratadas.'),
      p('A CONTRATADA utilizará os acessos exclusivamente para a execução deste contrato, por meio de profissionais ' +
        'identificados, e não aprovará pagamentos, transferências ou outras movimentações financeiras, salvo ' +
        'autorização expressa e por escrito da CONTRATANTE.'),
      p('Compete à CONTRATANTE definir os perfis de acesso concedidos e revogá-los a qualquer tempo, especialmente ' +
        'ao término do contrato. A CONTRATADA comunicará à CONTRATANTE, de imediato, qualquer suspeita de uso ' +
        'indevido de que tiver conhecimento.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // SERVIÇOS ADICIONAIS — só com autorização prévia
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_servicos_adicionais',
    titulo: 'Dos Serviços Adicionais',
    tipo: 'geral',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 40,
    revisar_juridico: false,
    variaveis: [],
    corpo: [
      p('Os serviços não compreendidos no escopo deste contrato somente serão executados mediante autorização ' +
        'prévia e expressa da CONTRATANTE, por escrito (inclusive por e-mail ou aplicativo de mensagens), após a ' +
        'apresentação, pela CONTRATADA, do respectivo escopo, valor e prazo de execução.'),
      p('Nenhum serviço adicional será executado ou cobrado sem a autorização prévia de que trata esta cláusula. ' +
        'Os serviços adicionais autorizados serão cobrados conforme o valor aprovado, juntamente com a mensalidade ' +
        'subsequente à sua execução, salvo condição diversa acordada.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // CONDIÇÕES ESPECÍFICAS DOS SERVIÇOS — vão para o ANEXO I, junto do serviço.
  // Só entram quando o serviço é contratado (casadas pelo nome do serviço —
  // ver NOME_PARA_CHAVE em motor.js — ou por contrato_meta.clausula_chaves).
  // Não repetem o escopo (ele vem da descrição do serviço, que pode variar por
  // cliente): só regras de execução e limites de responsabilidade.
  // ═══════════════════════════════════════════════════════════
  servico('servico_lancamento_notas', 'Escrituração de Notas Fiscais — Condições Específicas', 41, [
    'A escrituração abrange exclusivamente as espécies de documentos fiscais descritas no escopo deste serviço; documentos de outras espécies serão tratados como serviço adicional.',
    'A CONTRATANTE encaminhará, ou disponibilizará para captura, os documentos fiscais que não puderem ser obtidos eletronicamente pela CONTRATADA, em especial os relativos a serviços tomados.',
    'A CONTRATADA confere os dados dos documentos recebidos, classifica-os conforme o plano de contas da CONTRATANTE e aponta as divergências, duplicidades e ausências identificadas.',
    'Documentos recebidos após o prazo de envio serão escriturados no ciclo de execução seguinte.',
    'A CONTRATADA não responde pela emissão, pelo conteúdo ou pela regularidade fiscal de documentos emitidos por terceiros, nem pela apuração de tributos e transmissão de obrigações acessórias, que competem ao contador da CONTRATANTE.',
  ]),
  servico('servico_conciliacao_bancaria', 'Conciliação Bancária — Condições Específicas', 42, [
    'A conciliação abrange as contas bancárias informadas pela CONTRATANTE, na periodicidade prevista no escopo deste serviço.',
    'A CONTRATANTE fornecerá acesso de consulta ao internet banking, a integração bancária ou os extratos das contas, bem como os relatórios das adquirentes de cartões, quando necessários.',
    'A CONTRATADA confronta os movimentos dos extratos com os registros do sistema de gestão, classifica tarifas, juros e taxas e comunica as divergências identificadas, cabendo à CONTRATANTE esclarecer a natureza dos lançamentos não identificados.',
    'A identificação de cobranças indevidas não obriga a CONTRATADA a contestá-las perante instituições financeiras ou adquirentes, providência que compete à CONTRATANTE, salvo contratação específica.',
  ]),
  servico('servico_conciliacao_caixas', 'Conferência de Caixas — Condições Específicas', 43, [
    'A conferência é realizada a partir dos fechamentos de caixa registrados pela CONTRATANTE no sistema de gestão e dos comprovantes das formas de recebimento, nos prazos definidos entre as partes.',
    'A CONTRATADA aponta as sobras, faltas e divergências identificadas; a apuração de responsabilidades, o desconto de diferenças de funcionários e as medidas disciplinares competem exclusivamente à CONTRATANTE.',
    'A conferência é feita sobre os registros e documentos disponibilizados e não substitui a contagem física de numerário nem a guarda de valores, que permanecem sob responsabilidade da CONTRATANTE.',
  ]),
  servico('servico_estoques_lmc', 'Escrituração de Estoques e LMC — Condições Específicas', 44, [
    'Os lançamentos são realizados com base nas medições dos tanques, nas notas fiscais de entrada e nos registros de vendas fornecidos pela CONTRATANTE ou extraídos de seu sistema de gestão.',
    'A CONTRATANTE permanece responsável, perante a ANP e demais órgãos, pela realização e exatidão das medições físicas dos tanques, pela veracidade dos dados informados e pela guarda e apresentação do Livro de Movimentação de Combustíveis (LMC).',
    'A CONTRATADA aponta as variações de estoque identificadas acima da tolerância regulamentar, cabendo à CONTRATANTE a apuração de suas causas.',
  ]),
  servico('servico_contas_pagar', 'Contas a Pagar — Condições Específicas', 45, [
    'A CONTRATADA registra as contas a pagar no sistema de gestão a partir dos documentos de cobrança recebidos e, quando previsto no escopo, inclui os pagamentos no internet banking para aprovação da CONTRATANTE.',
    'A aprovação e a efetivação dos pagamentos são atos exclusivos da CONTRATANTE, que deverá conferir o beneficiário, o valor e a data de cada pagamento antes de aprová-lo.',
    'Os documentos de cobrança devem ser encaminhados à CONTRATADA com antecedência mínima de 2 (dois) dias úteis do vencimento; cobranças recebidas em prazo menor serão processadas na medida do possível.',
    'A CONTRATADA não responde por pagamentos não aprovados ou aprovados fora do prazo, por insuficiência de saldo, pelos encargos daí decorrentes, nem por boletos ou dados bancários adulterados por terceiros, ressalvada a culpa comprovada na conferência que lhe competia.',
  ]),
  servico('servico_faturamento', 'Faturamento — Condições Específicas', 46, [
    'O faturamento é realizado com base nas vendas a prazo, nos cadastros e nas condições comerciais definidos pela CONTRATANTE.',
    'A definição de limites de crédito, preços e prazos, bem como a cobrança de títulos vencidos e a negociação com clientes inadimplentes, competem exclusivamente à CONTRATANTE, salvo contratação específica.',
    'A CONTRATADA não responde pela inadimplência dos clientes da CONTRATANTE nem por informações cadastrais ou comerciais incorretas por ela fornecidas.',
  ]),
  servico('servico_cartoes_frota', 'Cartões Frota — Condições Específicas', 47, [
    'A CONTRATANTE fornecerá acesso aos portais das administradoras de cartões frota que utiliza, ou os relatórios necessários à execução do serviço.',
    'A CONTRATADA confere os valores repassados pelas administradoras com as vendas registradas e aponta as divergências identificadas; a contestação perante as administradoras compete à CONTRATANTE, salvo contratação específica.',
  ]),

  // ═══════════════════════════════════════════════════════════
  // PREÇO E PAGAMENTO — o quadro de preços fica no Anexo II.
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_preco_pagamento',
    titulo: 'Do Preço e das Condições de Pagamento',
    tipo: 'pagamento',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 50,
    revisar_juridico: true, // consequências do atraso dependem de definição
    // {{contrato.precoDescricao}}: valor fixo OU parcela fixa + variável (serviços
    // por unidade — cobra o realizado no mês). O parágrafo {{contrato.precoVariavel}}
    // some quando tudo é fixo.
    variaveis: ['contrato.precoDescricao', 'contrato.precoVariavel', 'pagamento.vencimentoDia', 'pagamento.forma', 'pagamento.encargosAtraso'],
    corpo: [
      p('{{contrato.precoDescricao}}'),
      p('{{contrato.precoVariavel}}'),
      p('O pagamento será realizado até o dia {{pagamento.vencimentoDia}} de cada mês, por meio de {{pagamento.forma}}.'),
      p('O atraso no pagamento acarretará {{pagamento.encargosAtraso}}, sem prejuízo das demais medidas previstas ' +
        'neste contrato e na legislação aplicável.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // REAJUSTE
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_reajuste',
    titulo: 'Do Reajuste',
    tipo: 'geral',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 55,
    revisar_juridico: true,
    variaveis: ['reajuste.indice', 'reajuste.periodicidade'],
    corpo: [
      p('Os valores previstos neste contrato serão reajustados a cada {{reajuste.periodicidade}}, pela variação ' +
        'acumulada do {{reajuste.indice}} no período, ou, na sua falta ou extinção, por índice oficial que ' +
        'legalmente o substitua, podendo as partes, de comum acordo, negociar condição diversa.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // VIGÊNCIA
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_vigencia',
    titulo: 'Da Vigência',
    tipo: 'geral',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 60,
    revisar_juridico: false,
    variaveis: ['vigencia.descricao'],
    corpo: [p('{{vigencia.descricao}}')],
  },

  // ═══════════════════════════════════════════════════════════
  // SUSPENSÃO
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_suspensao',
    titulo: 'Da Suspensão dos Serviços',
    tipo: 'geral',
    obrigatoria: false,
    condicao: { modo: 'sempre' },
    ordem: 65,
    revisar_juridico: true,
    variaveis: [],
    corpo: [
      p('A CONTRATADA poderá suspender a prestação dos serviços, mediante comunicação prévia, em caso de ' +
        'inadimplemento das obrigações de pagamento ou de descumprimento contratual relevante pela CONTRATANTE, ' +
        'restabelecendo-os após a regularização. A suspensão será proporcional e limitada ao necessário, ' +
        'preservadas as obrigações legais de guarda e devolução de informações.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // CANCELAMENTO, RESCISÃO E TRANSIÇÃO
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_rescisao',
    titulo: 'Do Cancelamento e da Rescisão',
    tipo: 'encerramento',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 70,
    revisar_juridico: true,
    variaveis: ['rescisao.avisoPrevio'],
    // Sem multa: cancelamento livre com aviso prévio, mensalidade proporcional no aviso.
    corpo: [
      p('Qualquer das partes poderá cancelar este contrato a qualquer tempo, sem incidência de multa, mediante ' +
        'aviso prévio por escrito de {{rescisao.avisoPrevio}}.'),
      p('Durante o período de aviso prévio, os serviços continuarão a ser prestados normalmente e a mensalidade ' +
        'continuará sendo cobrada, de forma proporcional aos dias do aviso que recaírem em cada mês, nas mesmas ' +
        'condições de pagamento deste contrato.'),
      p('O contrato poderá ser rescindido de pleno direito, independentemente de aviso, em caso de descumprimento ' +
        'de obrigação essencial não sanada no prazo concedido pela parte prejudicada.'),
      p('Encerrado o contrato, por qualquer motivo, a CONTRATADA entregará à CONTRATANTE, em até 10 (dez) dias, a ' +
        'posição das rotinas em andamento e das pendências conhecidas, bem como os documentos e arquivos da ' +
        'CONTRATANTE em seu poder, e a CONTRATANTE revogará os acessos concedidos à CONTRATADA.'),
      p('O encerramento não afasta as obrigações pendentes até a data do término, especialmente o pagamento dos ' +
        'serviços já prestados.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // RESPONSABILIDADE E LIMITAÇÃO
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_responsabilidade',
    titulo: 'Da Responsabilidade das Partes',
    tipo: 'juridica',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 75,
    revisar_juridico: true,
    variaveis: [],
    corpo: [
      p('Cada parte responde pelos danos diretos a que comprovadamente der causa, por dolo ou culpa, na execução ' +
        'deste contrato.'),
      p('A CONTRATADA executa os serviços com base nos documentos, informações e acessos fornecidos pela ' +
        'CONTRATANTE e não responde por consequências decorrentes de:'),
      lista([
        'documentos ou informações incorretos, incompletos ou intempestivos;',
        'decisões de gestão, aprovações de pagamento e demais atos praticados pela CONTRATANTE ou por seus prepostos;',
        'fraudes, golpes ou documentos adulterados por terceiros, ressalvada a culpa comprovada da CONTRATADA na conferência que lhe competia;',
        'indisponibilidades ou falhas de serviços de terceiros, como instituições financeiras, adquirentes, órgãos públicos e integrações externas.',
      ]),
      p('Os serviços deste contrato não substituem a contabilidade da CONTRATANTE nem a responsabilidade técnica de ' +
        'seu contador, a quem competem a apuração de tributos, a transmissão de obrigações acessórias e as ' +
        'demonstrações contábeis, salvo se expressamente incluídos no Anexo I.'),
      p('A responsabilidade total da CONTRATADA por perdas e danos decorrentes deste contrato fica limitada ao ' +
        'valor efetivamente pago pela CONTRATANTE nos 12 (doze) meses anteriores ao fato que lhe deu origem, ' +
        'excluídos lucros cessantes e danos indiretos, ressalvados os casos de dolo.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // INEXISTÊNCIA DE VÍNCULO
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_vinculo',
    titulo: 'Da Inexistência de Vínculo Empregatício',
    tipo: 'juridica',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 78,
    revisar_juridico: false,
    variaveis: [],
    corpo: [
      p('Este contrato não gera vínculo empregatício entre a CONTRATANTE e os profissionais da CONTRATADA, que ' +
        'atuarão sob a exclusiva direção, subordinação e responsabilidade da CONTRATADA.'),
      p('Cada parte é a única responsável pelas obrigações trabalhistas, previdenciárias, fiscais e securitárias ' +
        'relativas a seus empregados e prepostos, obrigando-se a ressarcir a outra por quaisquer valores que esta ' +
        'venha a ser compelida a pagar em razão de tais obrigações.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // CONFIDENCIALIDADE
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_confidencialidade',
    titulo: 'Da Confidencialidade',
    tipo: 'geral',
    obrigatoria: false,
    condicao: { modo: 'sempre' },
    ordem: 80,
    revisar_juridico: false,
    variaveis: [],
    corpo: [
      p('As partes obrigam-se a manter em sigilo as informações comerciais, técnicas, financeiras, dados, ' +
        'credenciais e documentos a que tiverem acesso em razão deste contrato, utilizando-as exclusivamente para ' +
        'a execução do objeto, e a não as divulgar a terceiros sem autorização, salvo por exigência legal ou de ' +
        'autoridade competente.'),
      p('A obrigação de confidencialidade subsiste durante a vigência do contrato e após o seu término, ' +
        'ressalvadas as informações que se tornem públicas sem culpa da parte receptora ou cuja divulgação seja ' +
        'legalmente exigida.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // LGPD — condicional (só quando algum serviço trata dados pessoais)
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_lgpd',
    titulo: 'Da Proteção de Dados Pessoais (LGPD)',
    tipo: 'lgpd',
    obrigatoria: false,
    condicao: { modo: 'flag', valor: 'envolve_dados_pessoais' },
    ordem: 82,
    revisar_juridico: true,
    variaveis: ['lgpd.papel'],
    corpo: [
      p('No tratamento de dados pessoais eventualmente necessário à execução dos serviços, as partes observarão a ' +
        'Lei nº 13.709/2018 (Lei Geral de Proteção de Dados Pessoais — LGPD).'),
      p('Para os fins deste contrato, a CONTRATANTE atua como controladora dos dados relativos à sua operação, e a ' +
        'CONTRATADA atua como {{lgpd.papel}}, tratando os dados exclusivamente conforme as finalidades e ' +
        'instruções necessárias à prestação dos serviços contratados.'),
      lista([
        'O tratamento limita-se às finalidades da execução dos serviços contratados;',
        'As partes adotarão medidas técnicas e administrativas de segurança adequadas à proteção dos dados;',
        'A CONTRATADA manterá confidencialidade e somente compartilhará dados quando necessário à execução ou por exigência legal;',
        'Eventual subcontratação observará deveres de proteção equivalentes;',
        'As partes cooperarão no atendimento a solicitações de titulares e no tratamento de incidentes de segurança;',
        'Encerrado o contrato, os dados serão devolvidos ou eliminados conforme a legislação e o acordado, ressalvadas as hipóteses de guarda obrigatória.',
      ]),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // NÃO CONTRATAÇÃO DE PROFISSIONAIS
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_nao_aliciamento',
    titulo: 'Da Não Contratação de Profissionais',
    tipo: 'juridica',
    obrigatoria: false,
    condicao: { modo: 'sempre' },
    ordem: 84,
    revisar_juridico: true,
    variaveis: [],
    corpo: [
      p('Durante a vigência deste contrato e pelo prazo de 12 (doze) meses após o seu término, a CONTRATANTE não ' +
        'contratará, direta ou indiretamente, como empregado ou prestador de serviços, profissionais que tenham ' +
        'atuado na execução deste contrato pela CONTRATADA, salvo concordância prévia e por escrito desta.'),
      p('O descumprimento desta cláusula sujeitará a CONTRATANTE ao pagamento de indenização equivalente a 6 ' +
        '(seis) vezes o valor da última mensalidade deste contrato, por profissional contratado.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // COMUNICAÇÕES
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_comunicacoes',
    titulo: 'Das Comunicações',
    tipo: 'geral',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 86,
    revisar_juridico: false,
    variaveis: [],
    corpo: [
      p('As comunicações relativas à rotina dos serviços poderão ser feitas pelos canais operacionais definidos ' +
        'entre as partes. As notificações formais, como as de rescisão, reajuste ou descumprimento contratual, ' +
        'serão feitas por escrito, por e-mail com confirmação de recebimento ou por correspondência, aos endereços ' +
        'indicados neste contrato ou posteriormente informados.'),
      p('Cada parte comunicará à outra, por escrito, qualquer alteração de seus endereços, e-mails ou ' +
        'representantes, sob pena de serem considerados válidos os anteriormente informados.'),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // DISPOSIÇÕES GERAIS
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_disposicoes',
    titulo: 'Das Disposições Gerais',
    tipo: 'juridica',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 90,
    revisar_juridico: false,
    variaveis: [],
    corpo: [
      lista([
        'Este contrato e seus anexos constituem o acordo integral entre as partes sobre o seu objeto e substituem a proposta comercial e quaisquer entendimentos anteriores; havendo divergência, prevalece o corpo deste contrato sobre os anexos.',
        'Qualquer alteração deste contrato somente terá validade se formalizada por termo aditivo, ressalvada a contratação de serviços adicionais na forma da cláusula própria.',
        'A tolerância de qualquer das partes quanto ao descumprimento de obrigação pela outra não constitui novação, renúncia ou alteração do pactuado.',
        'A nulidade ou invalidade de qualquer disposição não prejudica as demais, que permanecerão válidas e eficazes.',
        'Nenhuma das partes poderá ceder ou transferir este contrato sem a prévia anuência, por escrito, da outra.',
        'As partes reconhecem a validade da assinatura deste contrato por meio eletrônico, nos termos da Medida Provisória nº 2.200-2/2001 e da Lei nº 14.063/2020.',
      ]),
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // FORO
  // ═══════════════════════════════════════════════════════════
  {
    chave: 'geral_foro',
    titulo: 'Do Foro',
    tipo: 'encerramento',
    obrigatoria: true,
    condicao: { modo: 'sempre' },
    ordem: 99,
    revisar_juridico: false,
    variaveis: ['foro.comarca', 'foro.uf'],
    corpo: [
      p('Fica eleito o foro da Comarca de {{foro.comarca}}/{{foro.uf}} para dirimir as questões oriundas deste ' +
        'contrato, com renúncia a qualquer outro, por mais privilegiado que seja.'),
    ],
  },
];

// Cláusulas que saíram do catálogo padrão e devem ficar INATIVAS no banco
// (a migration 243 desativa). 'geral_servicos_contratados' virou o Anexo I.
export const CLAUSULAS_DESCONTINUADAS = ['geral_servicos_contratados'];
