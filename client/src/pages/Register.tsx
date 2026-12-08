import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';

export default function Register() {
  const { registerClinic } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    clinicName: '',
    clinicPhone: '',
    clinicAddress: '',
    adminName: '',
    email: '',
    password: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [field]: e.target.value });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await registerClinic(form);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center-page">
      <div className="card auth-card">
        <h1>Register your clinic</h1>
        <p className="muted">Creates your clinic and your admin account</p>
        <form onSubmit={onSubmit}>
          <label htmlFor="clinicName">Clinic name</label>
          <input id="clinicName" value={form.clinicName} onChange={set('clinicName')} required />
          <label htmlFor="clinicPhone">Clinic phone</label>
          <input id="clinicPhone" value={form.clinicPhone} onChange={set('clinicPhone')} required />
          <label htmlFor="clinicAddress">Clinic address</label>
          <input id="clinicAddress" value={form.clinicAddress} onChange={set('clinicAddress')} required />
          <label htmlFor="adminName">Your name (admin)</label>
          <input id="adminName" value={form.adminName} onChange={set('adminName')} required />
          <label htmlFor="email">Email</label>
          <input id="email" type="email" value={form.email} onChange={set('email')} required />
          <label htmlFor="password">Password (8+ characters)</label>
          <input id="password" type="password" value={form.password} onChange={set('password')} required minLength={8} />
          {error && <div className="error">{error}</div>}
          <button className="full" type="submit" disabled={busy}>
            {busy ? 'Creating...' : 'Create clinic'}
          </button>
        </form>
        <div className="link-row">
          Already registered? <Link to="/login">Log in</Link>
        </div>
      </div>
    </div>
  );
}
