// Tela de login dos dois portais (admin e cliente): mesmo esqueleto, textos e
// vitrine próprios de cada um (portaisLogin.js). As páginas (Login / ClienteLogin)
// ficam só com a regra de entrar; o visual vem das peças de PecasLogin.jsx.
// Aqui: saudação pela hora, "Lembrar meu e-mail" (guarda só o e-mail neste
// navegador) e o "Esqueceu a senha?".
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
// `Motion` (maiúsculo): o lint não enxerga `motion.div` em JSX como uso da variável
import { AnimatePresence, motion as Motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Copy, Loader2, Mail, X } from 'lucide-react';
import * as authResetService from '../../services/authResetService';
import { guardarEmailLogin } from '../../lib/loginLembrado';
import { PORTAIS } from './portaisLogin';
import { BotaoLogin, CampoLogin, CampoSenhaLogin, CascaLogin, ErroLogin, ItemLogin, MarcaLogin, TituloLogin } from './PecasLogin';

function saudacao() {
  const h = new Date().getHours();
  if (h < 5) return 'Boa noite';
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

export default function TelaLogin({ portal, email, onEmail, senha, onSenha, onSubmit, loading = false, erro = '' }) {
  const cfg = PORTAIS[portal];
  const [oi] = useState(saudacao);
  const [lembrar, setLembrar] = useState(true);
  const [resetAberto, setResetAberto] = useState(false);
  // Começa pela senha quando o e-mail já veio lembrado
  const [emailInicial] = useState(email);

  const enviar = (e) => {
    guardarEmailLogin(portal, email, lembrar);
    onSubmit(e);
  };

  return (
    <>
      <CascaLogin portal={portal}>
        <MarcaLogin marca={cfg.marca} selo={cfg.selo} />
        <TituloLogin sobre={oi} titulo={cfg.titulo} texto={cfg.texto} />

        <form onSubmit={enviar} className="space-y-4">
          <ErroLogin erro={erro} />

          <CampoLogin rotulo="E-mail" icone={Mail} name="email" type="email" required autoFocus={!emailInicial}
            autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false}
            value={email} onChange={(e) => onEmail(e.target.value)} aria-invalid={!!erro} placeholder="seu@email.com" />

          <CampoSenhaLogin name="senha" required autoFocus={!!emailInicial} autoComplete="current-password"
            value={senha} onChange={onSenha} aria-invalid={!!erro} placeholder="Sua senha"
            acao={(
              <button type="button" onClick={() => setResetAberto(true)}
                className="text-[12.5px] font-medium text-primary-300 transition-colors hover:text-primary-200">
                Esqueceu a senha?
              </button>
            )} />

          <ItemLogin>
            <label className="group flex w-fit cursor-pointer items-center gap-2.5">
              <input type="checkbox" checked={lembrar} onChange={(e) => setLembrar(e.target.checked)}
                className="h-4 w-4 rounded border-white/20 bg-white/5 accent-[#10766e]" />
              <span className="text-[13.5px] text-slate-300 transition-colors group-hover:text-white">Lembrar meu e-mail</span>
            </label>
          </ItemLogin>

          <BotaoLogin loading={loading}>Entrar</BotaoLogin>
        </form>

        <ItemLogin className="mt-8 border-t border-white/10 pt-5 text-center">
          <p className="text-sm text-slate-400">
            {cfg.outro.pergunta}{' '}
            <Link to={cfg.outro.href} className="font-medium text-primary-300 transition-colors hover:text-primary-200">{cfg.outro.rotulo}</Link>
          </p>
        </ItemLogin>
      </CascaLogin>

      <AnimatePresence>
        {resetAberto && <ModalEsqueceuSenha cfg={cfg} emailInicial={email} onFechar={() => setResetAberto(false)} />}
      </AnimatePresence>
    </>
  );
}

// ─── Esqueceu a senha ───────────────────────────────────────────
function ModalEsqueceuSenha({ cfg, emailInicial = '', onFechar }) {
  const [emailReset, setEmailReset] = useState(emailInicial);
  const [loading, setLoading] = useState(false);
  const [resposta, setResposta] = useState(null); // null = ainda não enviou
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onFechar(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onFechar]);

  const submit = async (e) => {
    e.preventDefault();
    setErro('');
    setLoading(true);
    try {
      setResposta((await authResetService.solicitarReset(emailReset)) || {});
    } catch (err) {
      setErro(err.message || 'Falha ao processar solicitação.');
    } finally {
      setLoading(false);
    }
  };

  const copiarLink = async () => {
    if (!resposta?.link) return;
    try {
      await navigator.clipboard.writeText(resposta.link);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1800);
    } catch { /* sem permissão de área de transferência */ }
  };

  return (
    <Motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur" onClick={onFechar}>
      <Motion.div role="dialog" aria-modal="true" aria-label="Recuperar acesso"
        initial={{ opacity: 0, y: 20, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 20, scale: 0.98 }}
        transition={{ duration: 0.2 }} onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0c1620] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-primary-400/30 bg-primary-500/20">
              <Mail className="h-4 w-4 text-primary-300" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">Recuperar acesso</h3>
              <p className="text-[11px] text-slate-400">Informe seu e-mail cadastrado</p>
            </div>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {resposta ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2 rounded-xl border border-primary-400/30 bg-primary-500/10 p-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary-300" aria-hidden="true" />
                <div className="text-[12.5px] leading-relaxed text-primary-100">
                  {resposta.link
                    ? 'Se este e-mail estiver cadastrado, geramos um link de redefinição (validade de 1 hora).'
                    : 'Se este e-mail estiver cadastrado, enviamos um link de redefinição para o seu e-mail (validade de 1 hora). Verifique também a caixa de spam.'}
                </div>
              </div>

              {resposta.ok && resposta.link && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Link de redefinição</p>
                  <div className="rounded-lg border border-white/10 bg-white/[0.04] p-2.5">
                    <p className="break-all font-mono text-[10.5px] text-slate-400">{resposta.link}</p>
                  </div>
                  <button type="button" onClick={copiarLink}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-primary-400/30 bg-primary-500/10 px-3 py-2 text-[12px] font-medium text-primary-200 transition-colors hover:bg-primary-500/20">
                    {copiado ? <><CheckCircle2 className="h-3.5 w-3.5" /> Link copiado</> : <><Copy className="h-3.5 w-3.5" /> Copiar link</>}
                  </button>
                  <p className="text-[10.5px] leading-relaxed text-accent-300/80">{cfg.reset.semEnvio}</p>
                </div>
              )}

              <button type="button" onClick={onFechar}
                className="h-10 w-full rounded-lg border border-white/10 bg-white/5 text-sm font-medium text-slate-200 transition-colors hover:bg-white/10">
                Fechar
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {erro && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-rose-300" aria-hidden="true" />
                  <p className="text-xs text-rose-200">{erro}</p>
                </div>
              )}
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-300">E-mail
                  <span className="relative mt-1.5 block">
                    <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                    <input type="email" required autoFocus autoComplete="username" value={emailReset}
                      onChange={(e) => setEmailReset(e.target.value)} placeholder="seu@email.com"
                      className="campo-login h-12 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-11 pr-4 text-base font-normal normal-case tracking-normal text-white placeholder:text-slate-500 transition-colors focus:border-primary-400/70 focus:bg-white/[0.06] focus:outline-none focus:ring-4 focus:ring-primary-500/15 sm:text-sm" />
                  </span>
                </label>
              </div>
              <p className="text-[10.5px] leading-relaxed text-slate-400">{cfg.reset.explicacao}</p>
              <div className="flex gap-2">
                <button type="button" onClick={onFechar}
                  className="h-10 flex-1 rounded-lg border border-white/10 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5">
                  Cancelar
                </button>
                <button type="submit" disabled={loading}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary-600 text-sm font-semibold text-white transition-colors hover:bg-primary-500 disabled:opacity-70">
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Enviar'}
                </button>
              </div>
            </form>
          )}
        </div>
      </Motion.div>
    </Motion.div>
  );
}
