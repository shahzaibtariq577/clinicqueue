import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { consultMinutes, formatClock, formatDuration, matchesFilter, sortVisits, StatusFilter, STATUS_FILTERS, waitMinutes } from '../dayView';
import { formatDay, formatPhone, STATUS_LABEL } from '../format';
import { Visit } from '../types';
import PatientHistory, { PatientSummary } from './PatientHistory';
import '../dayvisits.css';

// Must match MAX_LIST_DAYS on the server (visit.schema.ts).
const MAX_LIST_DAYS = 31;

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

interface Props {
  from: string; // "YYYY-MM-DD", first day
  to: string; // last day (same as from for one day)
  doctors: { doctorId: string; name: string }[]; // doctors who had tokens that day
  doctorId: string; // '' = all doctors
  status: StatusFilter;
  reloadKey: number; // changes when the page's Refresh button is pressed
  onDoctorChange: (doctorId: string) => void;
  onStatusChange: (status: StatusFilter) => void;
}

/** Admin only: every token of one day with patient, doctor, times, wait and consultation time. */
export default function DayVisits({ from, to, doctors, doctorId, status, reloadKey, onDoctorChange, onStatusChange }: Props) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [openPatient, setOpenPatient] = useState<PatientSummary | null>(null);

  const multiDay = from !== to;
  const tooLong = daysBetween(from, to) > MAX_LIST_DAYS;
  const period = multiDay ? `${formatDay(from)} to ${formatDay(to)}` : formatDay(from);

  // The server filters by day and doctor; the status filter is applied here
  // (so "Still open" can mean waiting + called + in consultation, like the report).
  useEffect(() => {
    if (tooLong) {
      setVisits([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    const qs = `${multiDay ? `from=${from}&to=${to}` : `date=${from}`}${doctorId ? `&doctorId=${doctorId}` : ''}`;
    api<{ visits: Visit[] }>(`/visits?${qs}`)
      .then((data) => !cancelled && setVisits(data.visits))
      .catch((err) => {
        if (cancelled) return;
        setVisits([]);
        setError(err instanceof Error ? err.message : 'Could not load the patients');
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [from, to, multiDay, tooLong, doctorId, reloadKey]);

  const sorted = useMemo(() => sortVisits(visits), [visits]);
  const shown = useMemo(() => sorted.filter((v) => matchesFilter(v.status, status)), [sorted, status]);
  const countFor = (f: StatusFilter) => sorted.filter((v) => matchesFilter(v.status, f)).length;

  const doctorName = doctors.find((d) => d.doctorId === doctorId)?.name ?? 'All doctors';
  const statusLabel = STATUS_FILTERS.find((f) => f.value === status)?.label ?? 'All';

  if (tooLong) {
    return (
      <section className="day-visits">
        <h2>Patients</h2>
        <p className="muted">
          The patient list shows up to {MAX_LIST_DAYS} days at a time. The totals above cover the whole range; pick a
          shorter range to see the patients.
        </p>
      </section>
    );
  }

  return (
    <section className="day-visits">
      <div className="day-head no-print">
        <h2>Patients {multiDay ? 'from' : 'on'} {period}</h2>
        <button type="button" className="small secondary" onClick={() => window.print()}>
          Print / save as PDF
        </button>
      </div>
      {/* Only visible on paper */}
      <p className="print-only">
        Patients {multiDay ? 'from' : 'on'} {period} · {doctorName} · {statusLabel}
      </p>

      <div className="day-filters no-print">
        <label htmlFor="day-doctor">Doctor</label>
        <select id="day-doctor" value={doctorId} onChange={(e) => onDoctorChange(e.target.value)}>
          <option value="">All doctors</option>
          {doctors.map((d) => (
            <option key={d.doctorId} value={d.doctorId}>
              {d.name}
            </option>
          ))}
        </select>
        <div className="status-buttons" role="group" aria-label="Filter by status">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              className={`small ${status === f.value ? '' : 'secondary'}`}
              aria-pressed={status === f.value}
              onClick={() => onStatusChange(f.value)}
            >
              {f.label} ({countFor(f.value)})
            </button>
          ))}
        </div>
      </div>

      {error && <div className="error">{error}</div>}
      {loading && visits.length === 0 && !error && <p className="muted">Loading...</p>}
      {!loading && !error && shown.length === 0 && <p className="muted">No patients match this filter.</p>}

      {shown.length > 0 && (
        <div className="card day-table-wrap">
          <table className="day-table">
            <thead>
              <tr>
                {multiDay && <th>Date</th>}
                <th>Token</th>
                <th>Patient</th>
                <th>Doctor</th>
                <th>Status</th>
                <th>Created</th>
                <th>Called</th>
                <th>Started</th>
                <th>Finished</th>
                <th>Wait</th>
                <th>Consultation</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((v) => (
                <tr key={v.id}>
                  {multiDay && <td>{v.date}</td>}
                  <td>{v.tokenNumber}</td>
                  <td>
                    {v.patient ? (
                      <>
                        <button type="button" className="link-btn" onClick={() => setOpenPatient(v.patient)}>
                          {v.patient.name}
                        </button>
                        <div className="muted">{formatPhone(v.patient.phone)}</div>
                      </>
                    ) : (
                      <span className="muted">Unknown patient</span>
                    )}
                  </td>
                  <td>{v.doctor?.name ?? '-'}</td>
                  <td>
                    <span className={`pill pill-${v.status}`}>{STATUS_LABEL[v.status]}</span>
                  </td>
                  <td>{formatClock(v.createdAt)}</td>
                  <td>{formatClock(v.calledAt)}</td>
                  <td>{formatClock(v.startedAt)}</td>
                  <td>{formatClock(v.completedAt)}</td>
                  <td>{formatDuration(waitMinutes(v))}</td>
                  <td>{formatDuration(consultMinutes(v))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted no-print">Click a patient's name to read their earlier visits and the doctor's notes.</p>

      {openPatient && <PatientHistory patient={openPatient} onClose={() => setOpenPatient(null)} />}
    </section>
  );
}
