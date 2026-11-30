// Contato/conversão da landing BPO Postos: resolve o número do WhatsApp (config
// → fallback cci_contato), monta os links e registra os eventos de analytics
// (dataLayer + Meta Pixel, mesmo padrão da /bpo-financeiro) e a conversão do
// Google Ads.

import { useEffect, useState } from 'react';
import { WHATSAPP_NUMERO } from './config';
import { obterContato, digitsOnly } from '../../services/cciContatoService';
import { pixelTrack, pixelTrackCustom } from '../../lib/metaPixel';
import { CONVERSOES, conversaoGoogleAds } from '../../lib/googleTag';

export function track(event, props = {}) {
  try {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event, pagina: 'bpo-postos', ...props });
  } catch { /* noop */ }
  try {
    if (event === 'whatsapp_click' || event === 'form_submit') pixelTrack('Lead', props);
    else if (event === 'video_play') pixelTrackCustom('VideoPlay', props);
  } catch { /* noop */ }
  // Google Ads: todo contato pelo WhatsApp desta página passa por aqui — os botões
  // (whatsapp_click) e o formulário, que também abre o WhatsApp (form_submit).
  // Um ponto só cobre todos, inclusive a barra fixa e o botão flutuante. Os links
  // abrem em nova aba, então não é preciso segurar a navegação pra enviar.
  if (event === 'whatsapp_click' || event === 'form_submit') conversaoGoogleAds(CONVERSOES.whatsappBpoPostos);
}

// Número resolvido 1x por page load e compartilhado por todos os CTAs.
const FIXO = digitsOnly(WHATSAPP_NUMERO);
let numeroCache = FIXO || null;
let promessa = null;
function resolverNumero() {
  if (numeroCache !== null) return Promise.resolve(numeroCache);
  if (!promessa) {
    promessa = obterContato()
      .then(c => { numeroCache = digitsOnly(c?.whatsapp_numero); return numeroCache; })
      .catch(() => { numeroCache = ''; return numeroCache; });
  }
  return promessa;
}

export function useNumeroWhats() {
  const [numero, setNumero] = useState(numeroCache);
  useEffect(() => {
    let vivo = true;
    if (numeroCache === null) resolverNumero().then(n => { if (vivo) setNumero(n); });
    return () => { vivo = false; };
  }, []);
  return numero || '';
}

// Sem número resolvido ainda (ou não cadastrado) o link abre o WhatsApp com a
// mensagem pronta e deixa a pessoa escolher o contato — nunca fica quebrado.
export function linkWhats(numero, mensagem) {
  const texto = encodeURIComponent((mensagem || '').trim());
  let d = digitsOnly(numero);
  // wa.me exige DDI. Número brasileiro cadastrado só com DDD (10/11 dígitos)
  // viraria outro país (ex.: DDD 27 = África do Sul) — completa com 55.
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return d ? `https://wa.me/${d}?text=${texto}` : `https://wa.me/?text=${texto}`;
}
