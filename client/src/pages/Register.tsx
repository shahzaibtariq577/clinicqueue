import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { ErrorBanner, FormField, PasswordInput } from '../ui';

const EMPTY = { clinicName: '', clinicPhone: '', clinicAddress: '', adminName: '', email: '', password: '', confirm: '' };
type Form = typeof EMPTY;
type Errors = Partial<Record<keyof Form, string>>;

/** Same limits as the server (auth.schema.ts), so mistakes are caught before sending. */
function validate(f: Form): Errors {
  const e: Errors = {};
  if (f.clinicName.trim().length < 2) e.clinicName = 'Enter the clinic name.';
  const phoneDigits = f.clinicPhone.replace(/\D/g, '');
  if (f.clinicPhone.trim().length < 7 || phoneDigits.length < 7) e.clinicPhone = 'Enter a phone number, for example 0321 1234567.';
  if (f.clinicAddress.trim().length < 2) e.clinicAddress = 'Enter the clinic address.';
  if (f.adminName.trim().length < 2) e.adminName = 'Enter your full name.';
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = 'Enter a valid email address.';
  if (f.password.length < 8) e.password = 'Use at least 8 characters.';
  if (f.confirm !== f.password) e.confirm = 'The two passwords do not match.';
  return e;
}

export default function Register() {
  const { registerClinic } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (field: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [field]: e.target.value });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    setError('');
    if (Object.keys(found).length > 0) return;

    setBusy(true);
    try {
      const { confirm: _confirm, ...data } = form;
      await registerClinic({
        ...data,
        clinicName: data.clinicName.trim(),
        clinicPhone: data.clinicPhone.trim(),
        clinicAddress: data.clinicAddress.trim(),
        adminName: data.adminName.trim(),
        email: data.email.trim(),
      });
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center-page auth-page">
      <div className="card auth-card wide">
        <div className="auth-brand">Clinic<b>Queue</b></div>
        <h1>Register your clinic</h1>
        <p className="muted">This creates your clinic and your admin account. You can add doctors and receptionists afterwards.</p>
        <form onSubmit={onSubmit} noValidate>
          <fieldset className="form-group">
            <legend>Clinic details</legend>
            <div className="form-stack">
              <FormField label="Clinic name" required error={errors.clinicName}>
                <input value={form.clinicName} onChange={set('clinicName')} autoComplete="organization" />
              </FormField>
              <FormField label="Clinic phone" required error={errors.clinicPhone} hint="Pakistan numbers: 0321 1234567 or 041 1234567">
                <input type="tel" value={form.clinicPhone} onChange={set('clinicPhone')} autoComplete="tel" inputMode="tel" />
              </FormField>
              <FormField label="Clinic address" required error={errors.clinicAddress}>
                <input value={form.clinicAddress} onChange={set('clinicAddress')} autoComplete="street-address" />
              </FormField>
            </div>
          </fieldset>

          <fieldset className="form-group">
            <legend>Admin account</legend>
            <div className="form-stack">
              <FormField label="Your name" required error={errors.adminName}>
                <input value={form.adminName} onChange={set('adminName')} autoComplete="name" />
              </FormField>
              <FormField label="Email" required error={errors.email} hint="You will log in with this email.">
                <input type="email" value={form.email} onChange={set('email')} autoComplete="username" />
              </FormField>
              <FormField label="Password" required error={errors.password} hint="At least 8 characters.">
                <PasswordInput value={form.password} onChange={set('password')} autoComplete="new-password" />
              </FormField>
              <FormField label="Confirm password" required error={errors.confirm}>
                <PasswordInput value={form.confirm} onChange={set('confirm')} autoComplete="new-password" />
              </FormField>
            </div>
          </fieldset>

          {error && <ErrorBanner message={error} />}
          <button className="full mt" type="submit" disabled={busy}>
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
