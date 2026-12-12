// Login do Portal Admin. O visual é o TelaLogin (compartilhado com o cliente);
// aqui fica só a regra de entrar.
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { loginAdmin, getAdminSession } from '../lib/auth';
import { emailLembrado } from '../lib/loginLembrado';
import TelaLogin from '../components/auth/TelaLogin';

export default function Login() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState(() => emailLembrado('admin'));
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (getAdminSession()) navigate('/admin/dashboard', { replace: true });
  }, [navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErro('');
    setLoading(true);
    try {
      await loginAdmin(email, senha);
      navigate('/admin/dashboard', { replace: true });
    } catch (err) {
      setErro(err.message || 'Falha ao entrar.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <TelaLogin portal="admin" email={email} onEmail={setEmail} senha={senha} onSenha={setSenha}
      onSubmit={handleSubmit} loading={loading} erro={erro} />
  );
}
