import { useEffect, useState } from 'react';
import { api } from '../api';
import { formatDay } from '../format';
import { Appointment, AppointmentStatus } from '../types';
import '../appointments.css';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../ui';

const LABEL: Record<AppointmentStatus, string> = { booked: 'Booked', converted: 'Checked in', cancelled: 'Cancelled' };
const STYLE: Record<AppointmentStatus, string> = { booked: 'waiting', converted: 'done', cancelled: 'cancelled' };

const formatTime = (t: string) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

/** A patient's appointments: date, doctor, status and token. Visits and notes stay in the patient history. */
export default function PatientAppointments({ patientId, today }: { patientId: string; today: string }) {
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let ignore = false;
    setItems(null);
    setError('');
    api<{ appointments: Appointment[] }>(`/patients/${patientId}/appointments`)
      .then((d) => !ignore && setItems(d.appointments))
      .catch((err) => !ignore && setError(err instanceof Error ? err.message : 'Could not load appointments'));
    return () => {
      ignore = true;
    };
  }, [patientId]);

  if (error) return <ErrorBanner message={error} />;
  if (!items) return <LoadingSkeleton lines={3} />;
  if (items.length === 0) return <EmptyState title="No appointments yet" text="Appointments booked for this patient will show here." />;

  return (
    <ul className="appt-history">
      {items.map((a) => (
        <li key={a.id}>
          <div>
            <strong>{formatDay(a.date)}</strong>
            {a.time && <> · {formatTime(a.time)}</>}
            <div className="muted">
              {a.doctor?.name ?? 'Unknown doctor'}
              {a.tokenNumber !== null && <> · Token #{a.tokenNumber}</>}
              {a.note && <> · {a.note}</>}
            </div>
            {a.reschedules?.map((r) => (
              <div className="muted" key={r.at}>Moved from {formatDay(r.fromDate)} {formatTime(r.fromTime)}: {r.reason}</div>
            ))}
          </div>
          {a.status === 'booked' && a.date < today ? (
            <span className="status no_show">Missed</span>
          ) : (
            <span className={`status ${STYLE[a.status]}`}>{LABEL[a.status]}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
