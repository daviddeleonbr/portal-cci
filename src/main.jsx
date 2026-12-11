import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { hidratarRAM } from './services/webpostoCacheV3'
import { aplicarTamanhoTextoSalvo } from './hooks/useTamanhoTexto'
import { iniciarAtualizacaoPwa } from './pwaUpdate'
// Escuta o 'beforeinstallprompt' desde o início (botão "Instalar app" do portal do cliente)
import './lib/instalacaoPwa'
import './lib/impressaoClara' // imprimir/PDF sempre no tema claro

// Acessibilidade: tamanho do texto escolhido pelo usuário (antes do 1º render)
aplicarTamanhoTextoSalvo()

// Autocorreção do PWA: se o CSS não veio (ex.: o service worker guardou o
// index.html no lugar do .css durante um deploy — o rewrite SPA da Vercel
// responde 200 com HTML para asset inexistente), a página abre "crua".
// Detecta pelo reset do Tailwind (body sem margem) e, 1x por sessão, descarta
// o SW e os caches e recarrega da rede.
function verificarCss() {
  try {
    const semCss = getComputedStyle(document.body).marginTop !== '0px';
    if (!semCss || sessionStorage.getItem('cci:reparo-css')) return;
    sessionStorage.setItem('cci:reparo-css', '1');
    Promise.all([
      navigator.serviceWorker?.getRegistrations?.().then(rs => Promise.all(rs.map(r => r.unregister()))),
      window.caches?.keys?.().then(ks => Promise.all(ks.map(k => caches.delete(k)))),
    ]).catch(() => {}).finally(() => window.location.reload());
  } catch { /* sem acesso ao storage: segue sem reparo */ }
}
if (document.readyState === 'complete') verificarCss();
else window.addEventListener('load', verificarCss, { once: true });

// Registra o service worker e passa a checar deploys novos periodicamente.
// Quando há versão nova, dispara o evento que o NovaVersaoToast escuta.
iniciarAtualizacaoPwa();

// Hidrata o cache RAM do IndexedDB ANTES de renderizar a app.
// Garante que no mount de qualquer página Webposto, o cache já está
// disponível pra leitura síncrona. Timeout de 500ms — se demorar mais,
// renderiza mesmo assim (cache vai funcionar quando hidratar terminar).
function montar() {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
Promise.race([
  hidratarRAM(),
  new Promise(r => setTimeout(r, 500)),
]).finally(montar);
