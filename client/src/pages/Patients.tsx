import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { formatPhone } from '../format';
import { Patient } from '../types';

const emptyForm = { name: '', phone: '', age: '', gender: '' };

export default function Patients() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [search, setSearch] = useState('');
  const [reload, setReload] = useState(0); // change this number to load the list again
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  // Load the list. Waits 300 ms after typing, so we do not call the server on every key.
  useEffect(() => {
    let ignore = false;
    const timer = setTimeout(async () => {
      try {
        const data = await api<{ patients: Patient[] }>(`/patients?search=${encodeURIComponent(search.trim())}`);
        if (!ignore) {
          setPatients(data.patients);
          setListError('');
        }
      } catch (err) {
        if (!ignore) setListError(err instanceof Error ? err.message : 'Could not load patients');
      } finally {
        if (!ignore) setLoading(false);
      }
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [search, reload]);

  const startEdit = (p: Patient) => {
    setEditingId(p.id);
    setForm({
      name: p.name,
      phone: formatPhone(p.phone),
      age: p.age === null ? '' : String(p.age),
      gender: p.gender ?? '',
    });
    setFormError('');
    setMessage('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetForm = () => {
    setEditingId(null);
    setForm(emptyForm);
    setFormError('');
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    setMessage('');
    setBusy(true);

    const body = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      ...(form.age !== '' ? { age: Number(form.age) } : {}),
      ...(form.gender ? { gender: form.gender } : {}),
    };

    try {
      if (editingId) {
        await api(`/patients/${editingId}`, { method: 'PATCH', body });
        setMessage(`${body.name} was updated.`);
      } else {
        await api('/patients', { method: 'POST', body });
        setMessage(`${body.name} was added.`);
      }
      resetForm();
      setReload((n) => n + 1);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save the patient');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <Link className="back-link" to="/">← Back to dashboard</Link>
      <h1>Patients</h1>
      <p className="muted">Search first. If the patient is already saved, you do not need to add them again.</p>

      <div className="card mt">
        <h2>{editingId ? 'Edit patient' : 'Add a new patient'}</h2>
        <form onSubmit={onSubmit}>
          <div className="form-grid">
            <div>
              <label htmlFor="p-name">Name</label>
              <input id="p-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} />
            </div>
            <div>
              <label htmlFor="p-phone">Phone (example: 0321 1234567)</label>
              <input id="p-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required />
            </div>
            <div>
              <label htmlFor="p-age">Age (optional)</label>
              <input id="p-age" type="number" min={0} max={120} value={form.age} onChange={(e) => setForm({ ...form, age: e.target.value })} />
            </div>
            <div>
              <label htmlFor="p-gender">Gender (optional)</label>
              <select id="p-gender" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                <option value="">Not set</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>
          {formError && <div className="error">{formError}</div>}
          {message && <div className="success">{message}</div>}
          <div className="row-actions mt">
            <button type="submit" disabled={busy}>
              {busy ? 'Saving...' : editingId ? 'Save changes' : 'Add patient'}
            </button>
            {editingId && (
              <button type="button" className="secondary" onClick={resetForm}>Cancel</button>
            )}
          </div>
        </form>
      </div>

      <div className="card mt">
        <h2>Find a patient</h2>
        <input
          placeholder="Type a name or phone number"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {listError && <div className="error">{listError}</div>}

        <div className="table-wrap mt">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Phone</th>
                <th>Age</th>
                <th>Gender</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {patients.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{formatPhone(p.phone)}</td>
                  <td>{p.age ?? '-'}</td>
                  <td>{p.gender ?? '-'}</td>
                  <td><button className="small secondary" onClick={() => startEdit(p)}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!loading && patients.length === 0 && (
          <p className="muted">{search.trim() ? 'No patient found. You can add them above.' : 'No patients yet.'}</p>
        )}
      </div>
    </div>
  );
}
