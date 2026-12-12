import { useEffect, useState } from 'react';
import { api } from '../api';
import { useToast } from '../ui';

const NAMES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
interface Day { day: string; isOpen: boolean; open: string; close: string }
const defaults = () => NAMES.map((day) => ({ day, isOpen: day !== 'sun', open: '09:00', close: '17:00' }));

export default function DoctorSchedule({ doctors, onSaved }: { doctors: { id: string; name: string }[]; onSaved: () => void }) {
  const toast = useToast();
  const [doctorId, setDoctorId] = useState('');
  const [days, setDays] = useState<Day[]>(defaults());
  const [minutes, setMinutes] = useState('');

  useEffect(() => {
    if (!doctorId) return;
    api<{ slotMinutes: number | null; days: Day[] | null }>(`/appointments/schedule/${doctorId}`)
      .then((d) => {
        setDays(d.days ?? defaults());
        setMinutes(d.slotMinutes ? String(d.slotMinutes) : '');
      })
      .catch(() => toast.error('Could not load the schedule'));
  }, [doctorId]);

  const change = (i: number, patch: Partial<Day>) => setDays(days.map((d, j) => (i === j ? { ...d, ...patch } : d)));

  const save = async (useClinic: boolean) => {
    try {
      await api(`/appointments/schedule/${doctorId}`, {
        method: 'PUT',
        body: { days: useClinic ? null : days, slotMinutes: useClinic || !minutes ? null : Number(minutes) },
      });
      toast.success('Schedule saved.');
      if (useClinic) {
        setDays(defaults());
        setMinutes('');
      }
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save');
    }
  };

  return (
    <details className="card mt">
      <summary>Doctor schedules (admin)</summary>
      <p className="muted">Doctor hours work only inside clinic hours.</p>
      <select aria-label="Schedule doctor" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
        <option value="">Choose a doctor</option>
        {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
      {doctorId && (
        <>
          {days.map((d, i) => (
            <div className="row-actions mt-sm" key={d.day}>
              <label><input type="checkbox" checked={d.isOpen} onChange={(e) => change(i, { isOpen: e.target.checked })} /> {d.day.toUpperCase()}</label>
              <input type="time" aria-label={`${d.day} from`} value={d.open} onChange={(e) => change(i, { open: e.target.value })} />
              <input type="time" aria-label={`${d.day} to`} value={d.close} onChange={(e) => change(i, { close: e.target.value })} />
            </div>
          ))}
          <label className="mt">Appointment minutes (empty = clinic default)
            <input type="number" min={5} max={120} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </label>
          <div className="row-actions mt">
            <button type="button" onClick={() => save(false)}>Save schedule</button>
            <button type="button" className="secondary" onClick={() => save(true)}>Use clinic hours</button>
          </div>
        </>
      )}
    </details>
  );
}
