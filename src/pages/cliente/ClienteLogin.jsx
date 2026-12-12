// Login do Portal do Cliente. O visual é o TelaLogin (compartilhado com o
// admin); aqui fica só a regra de entrar.
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { loginCliente, getClienteSession } from '../../lib/auth';
import { emailLembrado } from '../../lib/loginLembrado';
import { verificarPrimeiroAcesso } from '../../services/userImportService';
import { primeiraPaginaPermitida } from '../../utils/clientePrimeiraPagina';
import TelaLogin from '../../components/auth/TelaLogin';

export default function ClienteLogin() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState(() => emailLembrado('cliente'));
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    const s = getClienteSession();
    if (s) {
      // Decide o destino baseado nas permissões do usuário (ele pode
      // não ter `dashboard` e precisar abrir em outra página).
      navigate(primeiraPaginaPermitida(s), { replace: true });
    }
  }, [navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErro('');
    setLoading(true);
    try {
      // Primeiro acesso: usuário importado em lote, senha ainda NULL.
      // Redireciona para a tela de criar senha (a senha digitada é
      // ignorada — usuário define a definitiva lá).
      const precisaCriar = await verificarPrimeiroAcesso(email);
      if (precisaCriar) {
        navigate(`/cliente/criar-senha?email=${encodeURIComponent(email)}`);
        return;
      }
      const session = await loginCliente(email, senha);
      navigate(primeiraPaginaPermitida(session), { replace: true });
    } catch (err) {
      setErro(err.message || 'Falha ao entrar.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <TelaLogin portal="cliente" email={email} onEmail={setEmail} senha={senha} onSenha={setSenha}
      onSubmit={handleSubmit} loading={loading} erro={erro} />
  );
}
