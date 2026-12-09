import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { formatPhone } from '../format';
import { formatClock } from '../dayView';

// One finished visit from GET /patients/:id/history (doctor and admin only).
interface HistoryEntry {
  id: string;
  date: string;
  tokenNumber: number;
  startedAt: string | null;
  completedAt: string | null;
  doctor: { id: string; name: string };
  notes: string;
}

export interface PatientSummary {
  id: string;
  name: string;
  phone: string;
  age: number | null;
  gender: string | null;
}

/**
 * A pop-up for the admin: one patient's finished visits with the doctor's notes.
 * Uses GET /patients/:id/history (newest first, latest 20 finished visits).
 */
export default function PatientHistory({ patient, onClose }: { patient: PatientSummary; onClose: () => void }) {
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    setHistory(null);
    setError('');
    api<{ history: HistoryEntry[] }>(`/patients/${patient.id}/history`)
      .then((data) => !cancelled && setHistory(data.history))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : 'Could not load the history'));
    return () => {
      cancelled = true;
    };
  }, [patient.id]);

  // Escape closes the pop-up; the Close button gets the focus when it opens.
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const details = [patient.age !== null ? `${patient.age} years` : '', patient.gender ?? ''].filter(Boolean).join(', ');

  return (
    <div className="modal-backdrop no-print" onClick={onClose}>
      <div
        className="modal card"
        role="dialog"
        aria-modal="true"
        aria-label={`Visits of ${patient.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <h2>{patient.name}</h2>
            <p className="muted">
              {formatPhone(patient.phone)}
              {details && ` · ${details}`}
            </p>
          </div>
          <button ref={closeRef} type="button" className="small secondary" onClick={onClose}>
            Close
          </button>
        </div>

        {error && <div className="error">{error}</div>}
        {!history && !error && <p className="muted">Loading...</p>}
        {history && history.length === 0 && <p className="muted">This patient has no finished visits yet.</p>}

        {history && history.length > 0 && (
          <>
            <ul className="history-list">
              {history.map((h) => (
                <li key={h.id}>
                  <div className="history-top">
                    <b>{h.date}</b>
                    <span>Token {h.tokenNumber}</span>
                    <span>{h.doctor.name}</span>
                    <span className="muted">
                      {formatClock(h.startedAt)} to {formatClock(h.completedAt)}
                    </span>
                  </div>
                  {h.notes.trim() ? (
                    <p className="history-notes">{h.notes}</p>
                  ) : (
                    <p className="muted">No notes were written.</p>
                  )}
                </li>
              ))}
            </ul>
            {history.length === 20 && <p className="muted">Showing the latest 20 finished visits.</p>}
          </>
        )}
      </div>
    </div>
  );
}
