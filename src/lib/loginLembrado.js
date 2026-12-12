// "Lembrar meu e-mail" das telas de login: guarda SÓ o e-mail, neste navegador,
// por portal (admin / cliente). Nunca a senha.
const chave = (portal) => `cci_login_email_${portal}`;

export function emailLembrado(portal) {
  try { return localStorage.getItem(chave(portal)) || ''; } catch { return ''; }
}

export function guardarEmailLogin(portal, email, lembrar) {
  try {
    if (lembrar && email) localStorage.setItem(chave(portal), email.trim());
    else localStorage.removeItem(chave(portal));
  } catch { /* sem storage: segue sem lembrar */ }
}
