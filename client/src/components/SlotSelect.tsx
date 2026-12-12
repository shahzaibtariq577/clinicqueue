import { useEffect, useState } from 'react';
import { api } from '../api';

interface Props { id: string; doctorId: string; date: string; value: string; onChange: (t: string) => void; excludeId?: string; refresh?: unknown }

const label = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

/** Shows only the free time slots of one doctor on one day. */
export default function SlotSelect({ id, doctorId, date, value, onChange, excludeId, refresh }: Props) {
  const [slots, setSlots] = useState<string[]>([]);
  const [hint, setHint] = useState('');

  useEffect(() => {
    let ignore = false;
    setSlots([]);
    onChange('');
    setHint('');
    if (!doctorId || !date) return;
    const q = new URLSearchParams({ doctorId, date, ...(excludeId ? { excludeId } : {}) });
    api<{ open: boolean; slots: string[] }>(`/appointments/slots?${q}`)
      .then((d) => {
        if (ignore) return;
        setSlots(d.slots);
        setHint(!d.open ? 'Doctor is not available on this day.' : d.slots.length ? '' : 'All time slots are full.');
      })
      .catch((e) => !ignore && setHint(e instanceof Error ? e.message : 'Could not load times'));
    return () => {
      ignore = true;
    };
  }, [doctorId, date, excludeId, refresh]); // onChange is left out on purpose

  return (
    <>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Any time</option>
        {slots.map((t) => (
          <option key={t} value={t}>{label(t)}</option>
        ))}
      </select>
      {hint && <p className="muted mt-sm">{hint}</p>}
    </>
  );
}
