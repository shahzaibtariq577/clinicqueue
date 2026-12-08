import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { User } from '../AuthContext';

export default function StaffPanel({ currentUserId }: { currentUserId: string }) {
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'doctor',
    speciality: '',
  });

  const load = useCallback(async () => {
    try {
      const data = await api<{ users: User[] }>('/users');
      setUsers(data.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load staff');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onAdd = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await api('/users', {
        method: 'POST',
        body: {
          name: form.name,
          email: form.email,
          password: form.password,
          role: form.role,
          speciality: form.role === 'doctor' && form.speciality ? form.speciality : undefined,
        },
      });
      setMessage(`${form.name} was added. They can now log in with that email and password.`);
      setForm({ name: '', email: '', password: '', role: 'doctor', speciality: '' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add user');
    } finally {
      setBusy(false);
    }
  };

  const setActive = async (u: User, isActive: boolean) => {
    setError('');
    setMessage('');
    try {
      await api(`/users/${u.id}`, { method: 'PATCH', body: { isActive } });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update user');
    }
  };

  return (
    <div className="card">
      <h2>Staff accounts</h2>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  {u.name}
                  {u.speciality && <div className="muted">{u.speciality}</div>}
                </td>
                <td>{u.email}</td>
                <td><span className={`badge ${u.role}`}>{u.role}</span></td>
                <td>{u.isActive ? 'Active' : <span className="badge inactive">Deactivated</span>}</td>
                <td>
                  {u.id !== currentUserId &&
                    (u.isActive ? (
                      <button className="small danger" onClick={() => setActive(u, false)}>Deactivate</button>
                    ) : (
                      <button className="small secondary" onClick={() => setActive(u, true)}>Reactivate</button>
                    ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 style={{ marginTop: 24 }}>Add a doctor or receptionist</h2>
      <form onSubmit={onAdd}>
        <div className="form-grid">
          <div>
            <label htmlFor="s-name">Name</label>
            <input id="s-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </div>
          <div>
            <label htmlFor="s-email">Email</label>
            <input id="s-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </div>
          <div>
            <label htmlFor="s-pass">Password (8+ characters)</label>
            <input id="s-pass" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={8} />
          </div>
          <div>
            <label htmlFor="s-role">Role</label>
            <select id="s-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="doctor">Doctor</option>
              <option value="receptionist">Receptionist</option>
            </select>
          </div>
          {form.role === 'doctor' && (
            <div>
              <label htmlFor="s-spec">Speciality (optional)</label>
              <input id="s-spec" value={form.speciality} onChange={(e) => setForm({ ...form, speciality: e.target.value })} />
            </div>
          )}
        </div>
        {error && <div className="error">{error}</div>}
        {message && <div className="success">{message}</div>}
        <button type="submit" style={{ marginTop: 16 }} disabled={busy}>
          {busy ? 'Adding...' : 'Add user'}
        </button>
      </form>
    </div>
  );
}
