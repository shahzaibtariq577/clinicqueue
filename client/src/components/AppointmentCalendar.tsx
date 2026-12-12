import { useEffect, useState } from 'react';
import { api } from '../api';
import { formatDay } from '../format';
import { Appointment } from '../types';

const add = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
type Mode = 'day' | 'week' | 'month';

export default function AppointmentCalendar({ today, doctors, refresh }: { today: string; doctors: { id: string; name: string }[]; refresh: unknown }) {
  const [mode, setMode] = useState<Mode>('week');
  const [anchor, setAnchor] = useState(today);
  const [doctorId, setDoctorId] = useState('');
  const [items, setItems] = useState<Appointment[]>([]);
  const [error, setError] = useState('');

  const first = `${anchor.slice(0, 7)}-01`;
  const nextMonth = `${add(first, 32).slice(0, 7)}-01`;
  const from = mode === 'day' ? anchor : mode === 'week' ? add(anchor, -weekday(anchor)) : first;
  const to = mode === 'day' ? anchor : mode === 'week' ? add(from, 6) : add(nextMonth, -1);
  const days: string[] = [];
  for (let d = from; d <= to; d = add(d, 1)) days.push(d);

  useEffect(() => {
    let ignore = false;
    const q = new URLSearchParams({ from, to, ...(doctorId ? { doctorId } : {}) });
    api<{ appointments: Appointment[] }>(`/appointments?${q}`)
      .then((d) => {
        if (ignore) return;
        setItems(d.appointments.filter((a) => a.status !== 'cancelled'));
        setError('');
      })
      .catch((e) => !ignore && setError(e instanceof Error ? e.message : 'Could not load the calendar'));
    return () => {
      ignore = true;
    };
  }, [from, to, doctorId, refresh]);

  const move = (n: number) => setAnchor(mode === 'month' ? (n > 0 ? nextMonth : `${add(first, -1).slice(0, 7)}-01`) : add(anchor, n * (mode === 'week' ? 7 : 1)));

  return (
    <section className="card mt">
      <h2>Calendar</h2>
      <div className="row-actions">
        {(['day', 'week', 'month'] as Mode[]).map((m) => (
          <button key={m} type="button" className="small secondary" aria-pressed={mode === m} onClick={() => setMode(m)}>{m[0].toUpperCase() + m.slice(1)}</button>
        ))}
        <button type="button" className="small secondary" onClick={() => move(-1)}>Previous</button>
        <button type="button" className="small secondary" onClick={() => setAnchor(today)}>Today</button>
        <button type="button" className="small secondary" onClick={() => move(1)}>Next</button>
        <select aria-label="Calendar doctor" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
          <option value="">All doctors</option>
          {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      <div style={{ overflowX: 'auto' }}>
        <div className="mt" style={{ display: 'grid', gridTemplateColumns: mode === 'day' ? '1fr' : 'repeat(7, minmax(100px, 1fr))', gap: 4 }}>
          {mode === 'month' && Array.from({ length: weekday(first) }, (_, i) => <div key={i} />)}
          {days.map((day) => {
            const list = items.filter((a) => a.date === day);
            const shown = mode === 'month' ? list.slice(0, 3) : list;
            return (
              <div key={day} style={{ border: day === today ? '2px solid currentColor' : '1px solid #8884', borderRadius: 6, padding: 6, minHeight: 80 }}>
                <button type="button" className="small secondary" onClick={() => { setAnchor(day); setMode('day'); }}>{formatDay(day)}</button>
                {shown.map((a) => (
                  <div key={a.id}><small>{a.time || 'Any'} {a.patient?.name}{mode === 'day' && ` · ${a.doctor?.name}`}</small></div>
                ))}
                {list.length > shown.length && <small className="muted">+{list.length - shown.length} more</small>}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
