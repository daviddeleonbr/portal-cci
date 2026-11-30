// Configuração da landing de vendas do BPO de FECHAMENTO DE CAIXAS,
// CONCILIAÇÃO DE EXTRATOS e LMC (rota /bpo-postos).
//
// Tudo que o comercial precisa trocar sem mexer nas seções mora aqui.

// WhatsApp comercial — só dígitos, com DDI + DDD (ex.: '5511999998888').
// Vazio = usa o número cadastrado no admin (tabela cci_contato, o mesmo da
// landing principal). É o ÚNICO lugar pra trocar o número desta página.
export const WHATSAPP_NUMERO = '';

// Vídeo comercial (arquivo em public/videos/). Para trocar, basta apontar
// para outro arquivo. Com VIDEO_SRC vazio (null) a seção aparece com a capa e
// o aviso "vídeo em breve".
export const VIDEO_SRC = '/videos/CCI-Controladoria-1920x1080.mp4';
// Capa (thumbnail) do vídeo, ex.: '/videos/bpo-cci-capa.jpg'. Vazio = capa
// tipográfica desenhada em código (provisória, não é imagem de banco).
export const VIDEO_POSTER = null;

// Mensagens pré-preenchidas do WhatsApp, uma por ponto de conversão.
export const MENSAGENS = {
  padrao: 'Olá! Tenho interesse em conhecer o BPO da CCI para fechamento de caixas, conciliação de extratos e LMC.',
  hero: 'Olá! Quero terceirizar o fechamento de caixas, a conciliação de extratos e o LMC do meu posto. Como funciona o BPO da CCI?',
  video: 'Olá! Assisti ao vídeo de apresentação do BPO da CCI e gostaria de entender como funciona para o meu posto.',
  solucao: 'Olá! Quero conhecer como funciona a operação do BPO da CCI para postos de combustíveis.',
  servicos: 'Olá! Vi os serviços de fechamento de caixas, conciliação de extratos e LMC da CCI e quero entender como ficaria no meu posto.',
  processo: 'Olá! Quero começar pelo diagnóstico inicial do BPO da CCI para o meu posto.',
};

// Paleta oficial (referência — nas classes usamos os hex direto, em valores
// arbitrários do Tailwind, pra não cair nos overrides `html.dark .bg-white` etc.
// do portal: esta página tem tema próprio e ignora o claro/escuro do app).
export const CORES = {
  petroleo: '#0E766D',
  verde: '#0E7A6B',
  amarelo: '#FCB61A',
  offwhite: '#F7F7F7',
  preto: '#0D1117',
  grafite: '#22262B',
  azul: '#1F2B3A',
};
