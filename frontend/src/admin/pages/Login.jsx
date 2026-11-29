import { useState } from 'react';
import * as api from '../services/api';

const leerTema = () => {
  try {
    return localStorage.getItem('cp-theme') === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
};

// Pantalla de inicio de sesión del panel (un solo administrador: solo pide la contraseña).
// aviso: mensaje opcional, por ejemplo cuando la sesión venció.
export default function Login({ onLogin, aviso }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!password || sending) return;
    setSending(true);
    setError('');
    try {
      await api.login(password);
      onLogin();
    } catch (err) {
      setError(err.fromServer ? err.message : 'No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.');
      setPassword('');
      setSending(false);
    }
  };

  return (
    <div className="cp-admin" data-theme={leerTema()}>
      <main>
        <section className="card login">
          <div className="brand">
            <b>ChiriPay</b>
            <span>Vista de administración</span>
          </div>
          {aviso && <p role="status">{aviso}</p>}
          <form onSubmit={submit}>
            <label htmlFor="cp-clave">Contraseña</label>
            <input id="cp-clave" type="password" autoComplete="current-password" autoFocus required
              value={password} onChange={(e) => setPassword(e.target.value)} />
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="btn" type="submit" disabled={sending}>{sending ? 'Entrando…' : 'Entrar'}</button>
          </form>
        </section>
      </main>
    </div>
  );
}
