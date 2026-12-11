import { useEffect, useState } from 'react';
import { api } from '../api';
import { ErrorBanner, useToast } from '../ui';
import '../billing.css';

interface Doctor {
  id: string;
  name: string;
  fee: number | null;
}

export default function DoctorFees() {
  const toast = useToast();
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ doctors: Doctor[] }>('/billing/doctor-fees')
      .then((r) => {
        setDoctors(r.doctors);
        setValues(Object.fromEntries(r.doctors.map((d) => [d.id, d.fee?.toString() ?? ''])));
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  async function save(d: Doctor) {
    setError('');
    try {
      const v = values[d.id].trim();
      await api(`/billing/doctor-fees/${d.id}`, { method: 'PATCH', body: { fee: v ? Number(v) : null } });
      toast.success(`Fee saved for ${d.name}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section>
      <h2>Fee for each doctor</h2>
      <p>Leave a box empty to use the default fee.</p>
      {error && <ErrorBanner message={error} />}
      {doctors.map((d) => (
        <div className="bill-row" key={d.id}>
          <strong>{d.name}</strong>
          <span className="bill-actions">
            <input type="number" min="1" placeholder="Default" aria-label={`Fee for ${d.name}`}
              value={values[d.id] ?? ''} onChange={(e) => setValues({ ...values, [d.id]: e.target.value })} />
            <button type="button" onClick={() => save(d)}>Save fee</button>
          </span>
        </div>
      ))}
    </section>
  );
}
