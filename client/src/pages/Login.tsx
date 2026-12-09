import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { ErrorBanner, FormField, PasswordInput } from '../ui';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const found: typeof errors = {};
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) found.email = 'Enter a valid email address.';
    if (!password) found.password = 'Enter your password.';
    setErrors(found);
    setError('');
    if (Object.keys(found).length > 0) return;

    setBusy(true);
    try {
      await login(email.trim(), password);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center-page auth-page">
      <div className="card auth-card">
        <div className="auth-brand">Clinic<b>Queue</b></div>
        <h1>Log in</h1>
        <p className="muted">Use the email and password your clinic admin gave you.</p>
        <form onSubmit={onSubmit} noValidate>
          <div className="form-stack">
            <FormField label="Email" required error={errors.email}>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoFocus />
            </FormField>
            <FormField label="Password" required error={errors.password}>
              <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </FormField>
          </div>
          {error && <ErrorBanner message={error} />}
          <button className="full mt" type="submit" disabled={busy}>
            {busy ? 'Logging in...' : 'Log in'}
          </button>
        </form>
        <div className="link-row">
          New clinic? <Link to="/register">Register your clinic</Link>
        </div>
      </div>
    </div>
  );
}
