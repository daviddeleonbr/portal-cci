import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2, Mail, MailCheck } from 'lucide-react';
import { getClienteSession } from '../../lib/auth';
import { verificarPrimeiroAcesso } from '../../services/userImportService';
import { solicitarPrimeiroAcesso } from '../../services/authResetService';
import {
  AvisoLogin, BotaoLogin, CampoLogin, CascaLogin, ErroLogin, ItemLogin, MarcaLogin, TituloLogin,
} from '../../components/auth/PecasLogin';

// Primeiro acesso por link no e-mail: antes esta tela deixava definir a senha
// direto, e qualquer pessoa que soubesse o e-mail de um cliente sem senha podia
// criar a senha dele. Agora ela só pede o envio do link; a senha é criada na
// tela de /redefinir-senha, que só quem tem acesso à caixa de e-mail abre.
// Visual: mesmas peças do login (components/auth/PecasLogin.jsx).

const VOLTAR = { href: '/cliente/login', rotulo: 'Voltar ao login' };

export default function ClienteCriarSenha() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const email = useMemo(() => (params.get('email') || '').toLowerCase().trim(), [params]);

  const [verificando, setVerificando] = useState(true);
  const [elegivel, setElegivel] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState('');

  // Se já estiver logado, manda direto pro dashboard
  useEffect(() => {
    const s = getClienteSession();
    if (s) {
      navigate(`/cliente/${s.tipoCliente || 'webposto'}/dashboard`, { replace: true });
    }
  }, [navigate]);

  // Verifica elegibilidade ao montar
  useEffect(() => {
    let cancel = false;
    (async () => {
      if (!email) { setVerificando(false); return; }
      try {
        const ok = await verificarPrimeiroAcesso(email);
        if (!cancel) { setElegivel(ok); setVerificando(false); }
      } catch {
        if (!cancel) { setElegivel(false); setVerificando(false); }
      }
    })();
    return () => { cancel = true; };
  }, [email]);

  const enviarLink = async (e) => {
    e.preventDefault();
    setErro('');
    setLoading(true);
    try {
      const r = await solicitarPrimeiroAcesso(email);
      if (r.ok) { setEnviado(true); return; }
      if (r.motivo === 'nao_elegivel') { setElegivel(false); return; }
      setErro('Não conseguimos enviar o e-mail agora. Tente novamente em alguns minutos ou fale com a CCI.');
    } catch (err) {
      setErro(err.message || 'Falha ao enviar o link.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <CascaLogin portal="cliente" voltar={VOLTAR}>
      <MarcaLogin marca="CCI" selo="Primeiro acesso" />
      <TituloLogin sobre="Bem-vindo à CCI" titulo="Crie sua senha"
        texto="Este é o seu primeiro acesso. Para sua segurança, enviamos um link para o seu e-mail — por ele você cria a senha." />

      {verificando ? (
        <ItemLogin className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-5 py-8 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-primary-300" aria-hidden="true" /> Verificando seu acesso…
        </ItemLogin>
      ) : !email ? (
        <AvisoLogin tom="alerta" icone={AlertCircle} titulo="E-mail não informado">
          Volte para a tela de login e digite seu e-mail para iniciar o primeiro acesso.
        </AvisoLogin>
      ) : !elegivel ? (
        <AvisoLogin tom="ok" icone={CheckCircle2} titulo="Este e-mail já tem senha cadastrada">
          Use a tela de login com sua senha atual. Esqueceu? Clique em <em>“Esqueceu a senha?”</em> no login.
        </AvisoLogin>
      ) : enviado ? (
        <AvisoLogin tom="ok" icone={MailCheck} titulo="Link enviado">
          Enviamos para <strong className="font-semibold text-slate-200">{email}</strong> um link para criar sua senha (válido por 48 horas).
          Abra o e-mail e clique em <em>“Criar minha senha”</em>. Não chegou? Veja a caixa de spam.
        </AvisoLogin>
      ) : (
        <form onSubmit={enviarLink} className="space-y-4">
          <ErroLogin erro={erro} />
          <CampoLogin rotulo="E-mail" icone={Mail} type="email" value={email} readOnly
            className="cursor-not-allowed text-slate-400!" />
          <BotaoLogin loading={loading} textoCarregando="Enviando…">Enviar link para meu e-mail</BotaoLogin>
        </form>
      )}

      <ItemLogin className="mt-8 border-t border-white/10 pt-5 text-center">
        <Link to="/cliente/login" className="text-sm font-medium text-primary-300 transition-colors hover:text-primary-200">
          Já tenho uma senha — ir para o login
        </Link>
      </ItemLogin>
    </CascaLogin>
  );
}
