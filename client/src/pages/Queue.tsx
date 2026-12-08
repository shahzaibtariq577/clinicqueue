import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { formatPhone, STATUS_LABEL } from '../format';
import { Doctor, Patient, Visit, VisitStatus } from '../types';

type NextStatus = Exclude<VisitStatus, 'waiting'>;

// Which buttons to show for each status.
const ACTIONS: Record<VisitStatus, { to: NextStatus; label: string; style: string }[]> = {
  waiting: [
    { to: 'called', label: 'Call', style: '' },
    { to: 'no_show', label: 'No-show', style: 'secondary' },
    { to: 'cancelled', label: 'Cancel', style: 'danger' },
  ],
  called: [
    { to: 'in_consultation', label: 'Start', style: '' },
    { to: 'no_show', label: 'No-show', style: 'secondary' },
    { to: 'cancelled', label: 'Cancel', style: 'danger' },
  ],
  in_consultation: [{ to: 'done', label: 'Finish', style: '' }],
  done: [],
  no_show: [],
  cancelled: [],
};

export default function Queue() {
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [doctorFilter, setDoctorFilter] = useState('');
  const [listError, setListError] = useState('');

  // "Create token" form
  const [patientSearch, setPatientSearch] = useState('');
  const [matches, setMatches] = useState<Patient[]>([]);
  const [selected, setSelected] = useState<Patient | null>(null);
  const [doctorId, setDoctorId] = useState('');
  const [formError, setFormError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  // Load the list of doctors once.
  useEffect(() => {
    api<{ doctors: Doctor[] }>('/doctors')
      .then((data) => {
        setDoctors(data.doctors);
        if (data.doctors.length === 1) setDoctorId(data.doctors[0].id);
      })
      .catch((err) => setFormError(err instanceof Error ? err.message : 'Could not load doctors'));
  }, []);

  // Load today's tokens, and again every 15 seconds (live updates come in Phase 3).
  const loadVisits = useCallback(async () => {
    try {
      const qs = doctorFilter ? `?doctorId=${doctorFilter}` : '';
      const data = await api<{ visits: Visit[] }>(`/visits${qs}`);
      setVisits(data.visits);
      setListError('');
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not load the queue');
    }
  }, [doctorFilter]);

  useEffect(() => {
    loadVisits();
    const timer = setInterval(loadVisits, 15000);
    return () => clearInterval(timer);
  }, [loadVisits]);

  // Search patients while the receptionist types.
  useEffect(() => {
    const q = patientSearch.trim();
    if (selected || q.length < 2) {
      setMatches([]);
      return;
    }
    let ignore = false;
    const timer = setTimeout(async () => {
      try {
        const data = await api<{ patients: Patient[] }>(`/patients?search=${encodeURIComponent(q)}`);
        if (!ignore) setMatches(data.patients);
      } catch {
        if (!ignore) setMatches([]);
      }
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [patientSearch, selected]);

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !doctorId) return;
    setFormError('');
    setMessage('');
    setBusy(true);
    try {
      const data = await api<{ visit: Visit }>('/visits', {
        method: 'POST',
        body: { patientId: selected.id, doctorId },
      });
      setMessage(`Token ${data.visit.tokenNumber} was created for ${selected.name}.`);
      setSelected(null);
      setPatientSearch('');
      await loadVisits();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create the token');
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (v: Visit, to: NextStatus) => {
    if (to === 'cancelled' || to === 'no_show') {
      const word = to === 'cancelled' ? 'cancel' : 'mark as no-show';
      if (!window.confirm(`Do you want to ${word} token ${v.tokenNumber} (${v.patient?.name ?? 'patient'})?`)) return;
    }
    setListError('');
    try {
      await api(`/visits/${v.id}/status`, { method: 'PATCH', body: { status: to } });
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not change the status');
    }
    await loadVisits();
  };

  return (
    <div className="page">
      <Link className="back-link" to="/">← Back to dashboard</Link>
      <h1>Tokens and queue</h1>
      <p className="muted">Create a token for a patient, then move it along as the patient is seen.</p>

      <div className="card mt">
        <h2>Create a token</h2>
        <form onSubmit={onCreate}>
          <label htmlFor="q-patient">Patient</label>
          {selected ? (
            <div className="selected-box">
              <span>
                <strong>{selected.name}</strong> · {formatPhone(selected.phone)}
              </span>
              <button type="button" className="small secondary" onClick={() => setSelected(null)}>Change</button>
            </div>
          ) : (
            <>
              <input
                id="q-patient"
                placeholder="Type a name or phone number"
                value={patientSearch}
                onChange={(e) => setPatientSearch(e.target.value)}
                autoComplete="off"
              />
              {matches.length > 0 && (
                <div className="match-list">
                  {matches.map((p) => (
                    <button type="button" key={p.id} className="match-item" onClick={() => setSelected(p)}>
                      {p.name} · {formatPhone(p.phone)}
                    </button>
                  ))}
                </div>
              )}
              {patientSearch.trim().length >= 2 && matches.length === 0 && (
                <p className="muted">
                  No patient found. <Link to="/patients">Add the patient first</Link>.
                </p>
              )}
            </>
          )}

          <label htmlFor="q-doctor">Doctor</label>
          <select id="q-doctor" value={doctorId} onChange={(e) => setDoctorId(e.target.value)} required>
            <option value="">Choose a doctor</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
                {d.speciality ? ` (${d.speciality})` : ''}
              </option>
            ))}
          </select>
          {doctors.length === 0 && (
            <p className="muted">No doctors yet. The admin must add a doctor in Staff accounts.</p>
          )}

          {formError && <div className="error">{formError}</div>}
          {message && <div className="success">{message}</div>}
          <button type="submit" className="mt" disabled={busy || !selected || !doctorId}>
            {busy ? 'Creating...' : 'Create token'}
          </button>
        </form>
      </div>

      <div className="card mt">
        <div className="toolbar">
          <div>
            <h2>Today's queue</h2>
          </div>
          <div>
            <label htmlFor="q-filter">Show</label>
            <select id="q-filter" value={doctorFilter} onChange={(e) => setDoctorFilter(e.target.value)}>
              <option value="">All doctors</option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
        </div>
        {listError && <div className="error">{listError}</div>}

        <div className="table-wrap mt">
          <table>
            <thead>
              <tr>
                <th>Token</th>
                <th>Patient</th>
                <th>Doctor</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visits.map((v) => (
                <tr key={v.id}>
                  <td className="token-number">#{v.tokenNumber}</td>
                  <td>
                    {v.patient?.name ?? 'Unknown'}
                    {v.patient && <div className="muted">{formatPhone(v.patient.phone)}</div>}
                  </td>
                  <td>{v.doctor?.name ?? 'Unknown'}</td>
                  <td><span className={`status ${v.status}`}>{STATUS_LABEL[v.status]}</span></td>
                  <td>
                    <div className="row-actions">
                      {ACTIONS[v.status].map((a) => (
                        <button key={a.to} className={`small ${a.style}`} onClick={() => changeStatus(v, a.to)}>
                          {a.label}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {visits.length === 0 && !listError && <p className="muted">No tokens yet today.</p>}
      </div>
    </div>
  );
}
