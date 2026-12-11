// Impressão / PDF sempre no tema CLARO: a folha é branca. No escuro, o index.css
// (html.dark …) e as classes `dark:` pintariam o documento de azul-marinho.
// Tira a classe `dark` do <html> só durante a impressão e devolve depois.
// beforeprint/afterprint cobrem window.print() e Ctrl+P; o matchMedia('print')
// cobre navegadores que só avisam por ele (Safari).
let escuroAntes = false;
let imprimindo = false;

function antes() {
  if (imprimindo) return;
  imprimindo = true;
  const root = document.documentElement;
  escuroAntes = root.classList.contains('dark');
  if (escuroAntes) root.classList.remove('dark');
}

function depois() {
  if (!imprimindo) return;
  imprimindo = false;
  if (escuroAntes) document.documentElement.classList.add('dark');
  escuroAntes = false;
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeprint', antes);
  window.addEventListener('afterprint', depois);
  const mq = window.matchMedia?.('print');
  mq?.addEventListener?.('change', (e) => (e.matches ? antes() : depois()));
}
