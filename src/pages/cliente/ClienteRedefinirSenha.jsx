// Redefinir / criar a senha pelo link do e-mail (vale para os dois portais: o
// token diz de quem é). Visual: mesmas peças do login (PecasLogin.jsx).
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { AlertCircle, Check, CheckCircle2, Loader2 } from 'lucide-react';
import * as authResetService from '../../services/authResetService';
import {
  AvisoLogin, BotaoLogin, CampoSenhaLogin, CascaLogin, ErroLogin, ItemLogin, MarcaLogin, TituloLogin,
} from '../../components/auth/PecasLogin';

const SENHA_MIN = 6;

export default function ClienteRedefinirSenha() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token') || '';

  const [validando, setValidando] = useState(true);
  const [usuario, setUsuario] = useState(null);
  const [erroValidacao, setErroValidacao] = useState('');

  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState(false);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const r = await authResetService.validarToken(token);
        if (cancelado) return;
        if (!r.ok) {
          const map = {
            token_vazio:     'Link inválido. Verifique se você copiou a URL completa.',
            nao_encontrado:  'Link inválido ou inexistente.',
            ja_usado:        'Este link já foi usado. Solicite uma nova redefinição.',
            expirado:        'Este link expirou. Solicite uma nova redefinição.',
            usuario_invalido:'Usuário inválido ou inativo.',
          };
          setErroValidacao(map[r.motivo] || 'Link inválido.');
        } else {
          setUsuario(r.usuario);
        }
      } catch (e) {
        if (!cancelado) setErroValidacao(e.message || 'Falha ao validar link.');
      } finally {
        if (!cancelado) setValidando(false);
      }
    })();
    return () => { cancelado = true; };
  }, [token]);

  const tamanhoOk = senha.length >= SENHA_MIN;
  const iguais = confirmacao.length > 0 && senha === confirmacao;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErro('');
    if (!tamanhoOk) {
      setErro(`A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`);
      return;
    }
    if (senha !== confirmacao) {
      setErro('As senhas não coincidem.');
      return;
    }
    setSalvando(true);
    try {
      const r = await authResetService.redefinirSenha(token, senha);
      setSucesso(true);
      const destino = r?.usuario?.tipo === 'admin' ? '/admin' : '/cliente/login';
      setTimeout(() => navigate(destino, { replace: true }), 2200);
    } catch (e) {
      setErro(e.message || 'Falha ao redefinir senha.');
    } finally {
      setSalvando(false);
    }
  };

  const ehAdmin = usuario?.tipo === 'admin';
  const linkVoltar = ehAdmin ? '/admin' : '/cliente/login';
  const botaoLogin = (
    <Link to={linkVoltar}
      className="inline-flex h-10 items-center justify-center rounded-lg border border-primary-400/30 bg-primary-500/10 px-4 text-sm font-medium text-primary-200 transition-colors hover:bg-primary-500/20">
      Ir para o login
    </Link>
  );

  return (
    // lado fixo: a vitrine não troca de lado quando o link revela de qual portal é
    <CascaLogin portal={ehAdmin ? 'admin' : 'cliente'} lado="esquerda" voltar={{ href: linkVoltar, rotulo: 'Voltar ao login' }}>
      <MarcaLogin marca={ehAdmin ? 'CCI Admin' : 'CCI'} selo="Redefinir senha" />
      <TituloLogin sobre={usuario?.email} titulo="Crie uma nova senha"
        texto="Escolha a senha que você vai usar para entrar no portal." />

      {validando ? (
        <ItemLogin className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-5 py-8 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-primary-300" aria-hidden="true" /> Validando link…
        </ItemLogin>
      ) : erroValidacao ? (
        <AvisoLogin tom="erro" icone={AlertCircle} titulo="Não foi possível usar este link" acao={botaoLogin}>
          {erroValidacao}
        </AvisoLogin>
      ) : sucesso ? (
        <AvisoLogin tom="ok" icone={CheckCircle2} titulo="Senha redefinida com sucesso" acao={botaoLogin}>
          Levando você para o login…
        </AvisoLogin>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <ErroLogin erro={erro} />

          <CampoSenhaLogin rotulo="Nova senha" name="nova-senha" required minLength={SENHA_MIN} autoFocus
            autoComplete="new-password" value={senha} onChange={setSenha} placeholder={`Mínimo ${SENHA_MIN} caracteres`} />
          <CampoSenhaLogin rotulo="Confirme a nova senha" name="confirmar-senha" required minLength={SENHA_MIN}
            autoComplete="new-password" value={confirmacao} onChange={setConfirmacao} placeholder="Repita a senha" />

          {/* O que falta para a senha valer (as mesmas regras conferidas ao enviar) */}
          <ItemLogin>
            <ul className="space-y-1.5 text-[12.5px]">
              <Requisito ok={tamanhoOk}>Pelo menos {SENHA_MIN} caracteres</Requisito>
              <Requisito ok={iguais}>As duas senhas iguais</Requisito>
            </ul>
          </ItemLogin>

          <BotaoLogin loading={salvando} textoCarregando="Salvando…">Redefinir senha</BotaoLogin>
        </form>
      )}
    </CascaLogin>
  );
}

function Requisito({ ok, children }) {
  return (
    <li className={`flex items-center gap-2 transition-colors ${ok ? 'text-primary-200' : 'text-slate-500'}`}>
      <span className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border transition-colors ${ok ? 'border-primary-400/50 bg-primary-500/25' : 'border-white/15'}`}>
        {ok && <Check className="h-3 w-3" aria-hidden="true" />}
      </span>
      {children}
    </li>
  );
}
