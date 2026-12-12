import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { formatDay, formatPhone } from '../format';
import { useToast } from '../ui';

interface Entry { id: string; date: string; patient: string; phone: string; doctor: string; hasSlot: boolean }

export default function WaitingList({ patientId, doctorId, date, refresh }: { patientId?: string; doctorId: string; date: string; refresh: unknown }) {
  const toast = useToast();
  const [entries, setEntries] = useState<Entry[]>([]);

  const load = useCallback(() => {
    api<{ entries: Entry[] }>('/appointments/waiting').then((d) => setEntries(d.entries)).catch(() => toast.error('Could not load the waiting list'));
  }, []);
  useEffect(load, [load, refresh]);

  const act = async (path: string, method: 'POST' | 'PATCH', ok: string, body?: object) => {
    try {
      await api(path, { method, body });
      toast.success(ok);
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Something went wrong');
    }
  };

  return (
    <section className="card mt">
      <h2>Waiting list</h2>
      <p className="muted">For a full day: choose patient, doctor and date in the booking form above, then press this button.</p>
      <button type="button" className="small" disabled={!patientId || !doctorId || !date} onClick={() => act('/appointments/waiting', 'POST', 'Added to waiting list.', { patientId, doctorId, date })}>
        Add to waiting list
      </button>
      <ul className="appt-history">
        {entries.map((e) => (
          <li key={e.id}>
            <div>
              <strong>{e.patient}</strong> · {formatPhone(e.phone)}
              <div className="muted">{formatDay(e.date)} · {e.doctor}{e.hasSlot && ' · A slot is free now: book it above'}</div>
            </div>
            <button type="button" className="small danger" onClick={() => act(`/appointments/waiting/${e.id}/remove`, 'PATCH', 'Removed.')}>Remove</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
