// Tag do Google (Google Ads) da CCI — medição de conversão das campanhas.
//
// Carregada SOB DEMANDA apenas na landing de campanha (/bpo-postos), pelo mesmo
// motivo do Meta Pixel (ver metaPixel.js): NÃO entra no index.html porque ele
// também serve o portal admin/cliente logado. Um contêiner de tag deixa quem
// administra a conta do Google injetar script na página — isso não pode rodar
// onde ficam o token de sessão e os dados financeiros dos clientes.
//
// O contêiner GTM-5B7PVHLZ é a "tag do Google" da conta de Ads 436-173-8486 e já
// traz o destino AW-18605069144 configurado (por isso não há gtag('config')).
//
// init() é idempotente: pode ser chamado mais de uma vez sem recarregar o script.

const TAG_ID = 'GTM-5B7PVHLZ';

// Ações de conversão do Google Ads (send_to = ID de conversão / rótulo).
export const CONVERSOES = {
  // "WhatsApp – BPO Postos" (categoria Contato, contagem "Uma")
  whatsappBpoPostos: 'AW-18605069144/5psSCInFz8IdENimy6dF',
};

let iniciado = false;

export function initGoogleTag() {
  if (iniciado || typeof window === 'undefined') return;
  iniciado = true;
  // Equivalente ao snippet oficial. O gtag precisa empurrar o objeto `arguments`
  // (não um array) — é assim que a biblioteca diferencia comando de evento comum.
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function gtag() { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtm.js?id=${TAG_ID}`;
  document.head.appendChild(s);
}

// Dispara uma conversão. Nunca lança nem bloqueia: com bloqueador de anúncios
// (gtag ausente ou script barrado) o clique do usuário segue normalmente.
export function conversaoGoogleAds(sendTo) {
  try {
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('event', 'conversion', { send_to: sendTo });
    }
  } catch { /* noop */ }
}
