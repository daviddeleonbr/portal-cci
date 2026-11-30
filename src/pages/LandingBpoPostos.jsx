// Landing de VENDAS — BPO de fechamento de caixas, conciliação de extratos
// bancários e LMC para postos de combustíveis. Rota: /bpo-postos.
//
// Página de campanha com escopo FECHADO nesses três serviços (não confundir com
// a /bpo-financeiro, que vende o BPO financeiro completo). Não promover aqui
// outros produtos da CCI, nem prometer número/resultado.
//
// Narrativa: hero → vídeo comercial → problema (3 blocos) → solução → três
// pilares → transformação → contratação → para quem → diferencial → dúvidas +
// formulário → CTA final. Peças em src/components/landingBpoPostos/; o que o
// comercial troca (WhatsApp, vídeo, mensagens) fica em config.js.
//
// Tema próprio (paleta oficial em hex), independente do claro/escuro do portal.
// Carregada sob demanda (React.lazy no App) pra não pesar no bundle do portal.

import { useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import '../components/landingBpoPostos/landing.css';
import { track } from '../components/landingBpoPostos/contato';
import { initPixel, pixelPageView } from '../lib/metaPixel';
import { initGoogleTag } from '../lib/googleTag';
import Hero from '../components/landingBpoPostos/Hero';
import { DepoisDoExpediente, NarrativaDivergencia, Dependencia } from '../components/landingBpoPostos/Problema';
import SecaoVideo from '../components/landingBpoPostos/Video';
import { Solucao, Pilares } from '../components/landingBpoPostos/Servicos';
import { Transformacao, ComoFunciona, ParaQuem, Diferencial } from '../components/landingBpoPostos/Jornada';
import { BarraMobile, Duvidas, CtaFinal, Navegacao, Rodape, WhatsFlutuante } from '../components/landingBpoPostos/Conversao';

const TITULO = 'BPO de Fechamento de Caixas, Conciliação de Extratos e LMC para Postos | CCI';
const DESCRICAO = 'A CCI assume o fechamento de caixas, a conciliação de extratos bancários e o LMC do seu posto de combustíveis, com equipe especializada e processo estruturado.';

// SEO por rota (SPA: não há <head> por página) — aplica na montagem e desfaz ao sair.
function useSeo() {
  useEffect(() => {
    const url = `${window.location.origin}/bpo-postos`;
    const tituloAntigo = document.title;
    document.title = TITULO;
    const desfazer = [];
    const meta = (attr, chave, valor) => {
      let el = document.head.querySelector(`meta[${attr}="${chave}"]`);
      if (el) {
        const antigo = el.getAttribute('content');
        desfazer.push(() => el.setAttribute('content', antigo ?? ''));
      } else {
        el = document.createElement('meta');
        el.setAttribute(attr, chave);
        document.head.appendChild(el);
        desfazer.push(() => el.remove());
      }
      el.setAttribute('content', valor);
    };
    meta('name', 'description', DESCRICAO);
    meta('name', 'robots', 'index, follow');
    meta('name', 'theme-color', '#F7F7F7');
    meta('property', 'og:type', 'website');
    meta('property', 'og:locale', 'pt_BR');
    meta('property', 'og:site_name', 'CCI Consultoria Inteligente');
    meta('property', 'og:title', TITULO);
    meta('property', 'og:description', DESCRICAO);
    meta('property', 'og:url', url);
    meta('property', 'og:image', `${window.location.origin}/logo-cci-landing.png`);
    meta('name', 'twitter:card', 'summary');
    meta('name', 'twitter:title', TITULO);
    meta('name', 'twitter:description', DESCRICAO);

    const canonical = document.createElement('link');
    canonical.rel = 'canonical';
    canonical.href = url;
    document.head.appendChild(canonical);
    desfazer.push(() => canonical.remove());

    // Dados estruturados: só o que é fato (serviço, público, quem presta).
    const ld = document.createElement('script');
    ld.type = 'application/ld+json';
    ld.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Service',
      name: 'BPO de fechamento de caixas, conciliação de extratos e LMC',
      serviceType: 'BPO financeiro para postos de combustíveis',
      description: DESCRICAO,
      url,
      areaServed: 'BR',
      audience: { '@type': 'BusinessAudience', audienceType: 'Proprietários e gestores de postos de combustíveis' },
      provider: { '@type': 'Organization', name: 'CCI Consultoria Inteligente', url: window.location.origin },
    });
    document.head.appendChild(ld);
    desfazer.push(() => ld.remove());

    document.documentElement.classList.add('lp-bpo-rolagem');
    desfazer.push(() => document.documentElement.classList.remove('lp-bpo-rolagem'));

    return () => { document.title = tituloAntigo; desfazer.forEach(f => f()); };
  }, []);
}

export default function LandingBpoPostos() {
  useSeo();

  // Analytics: visita + profundidade de rolagem (1x cada marco).
  useEffect(() => {
    initPixel();
    pixelPageView();
    initGoogleTag();
    track('page_view');
    const marcos = { 25: false, 50: false, 75: false, 90: false };
    const aoRolar = () => {
      const h = document.documentElement;
      const pct = ((h.scrollTop + window.innerHeight) / h.scrollHeight) * 100;
      Object.keys(marcos).forEach((m) => {
        if (!marcos[m] && pct >= Number(m)) { marcos[m] = true; track(`scroll_${m}`); }
      });
    };
    window.addEventListener('scroll', aoRolar, { passive: true });
    return () => window.removeEventListener('scroll', aoRolar);
  }, []);

  return (
    // reducedMotion="user": quem pede menos movimento no sistema não recebe
    // transform/layout animados (os componentes também nascem no estado final).
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#F7F7F7] text-[#0D1117] antialiased selection:bg-[#FCB61A] selection:text-[#0D1117]">
        <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-[#0D1117] focus:px-4 focus:py-2 focus:text-sm focus:text-[#F7F7F7]">
          Pular para o conteúdo
        </a>
        <Navegacao />
        <main id="conteudo">
          <Hero />
          <SecaoVideo />
          <DepoisDoExpediente />
          <NarrativaDivergencia />
          <Dependencia />
          <Solucao />
          <Pilares />
          <Transformacao />
          <ComoFunciona />
          <ParaQuem />
          <Diferencial />
          <Duvidas />
          <CtaFinal />
        </main>
        <Rodape />
        <WhatsFlutuante />
        <BarraMobile />
      </div>
    </MotionConfig>
  );
}
