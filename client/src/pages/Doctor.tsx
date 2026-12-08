import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { formatPhone, STATUS_LABEL } from '../format';
import { connectStaffSocket } from '../socket';
import { Visit, VisitStatus } from '../types';
import '../doctor.css';

// The server adds "notes" for doctors (never for receptionists).
type DoctorVisit = Visit & { notes?: string };

interface HistoryItem {
  id: string;
  date: string;
  tokenNumber: number;
  doctor: { id: string; name: string };
  notes: string;
}

type NextStatus = Exclude<VisitStatus, 'waiting'>;

export default function Doctor() {
  const [visits, setVisits] = useState<DoctorVisit[]>([]);
  const [live, setLive] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Notes box for the current patient
  const [notes, setNotes] = useState('');
  const [savedNotes, setSavedNotes] = useState('');
  const [noteMessage, setNoteMessage] = useState('');

  // Earlier visits of the current patient
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyError, setHistoryError] = useState('');

  // The server only sends this doctor's own visits of today.
  const loadVisits = useCallback(async () => {
    try {
      const data = await api<{ visits: DoctorVisit[] }>('/visits');
      setVisits(data.visits);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the queue');
    }
  }, []);

  const loadRef = useRef(loadVisits);
  useEffect(() => {
    loadRef.current = loadVisits;
    loadVisits();
  }, [loadVisits]);

  // Live updates: the server says "queue:updated" and we reload. 60-second reload is the safety net.
  useEffect(() => {
    const socket = connectStaffSocket();
    socket.on('connect', () => {
      setLive(true);
      loadRef.current();
    });
    socket.on('disconnect', () => setLive(false));
    socket.on('queue:updated', () => loadRef.current());
    const fallback = setInterval(() => loadRef.current(), 60000);
    return () => {
      clearInterval(fallback);
      socket.close();
    };
  }, []);

  // Sort the day into groups.
  const byToken = (a: DoctorVisit, b: DoctorVisit) => a.tokenNumber - b.tokenNumber;
  const waiting = visits.filter((v) => v.status === 'waiting').sort(byToken);
  const called = visits.filter((v) => v.status === 'called').sort(byToken);
  const inConsultation = visits.find((v) => v.status === 'in_consultation') ?? null;
  const done = visits
    .filter((v) => v.status === 'done')
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));

  // The patient the doctor is working with: in consultation, else called, else the last one finished
  // (so notes can still be written just after pressing Finish).
  const current: DoctorVisit | null = inConsultation ?? called[0] ?? done[0] ?? null;
  const currentId = current?.id ?? '';
  const currentPatientId = current?.patient?.id ?? '';
  const canWriteNotes = current?.status === 'in_consultation' || current?.status === 'done';
  const dirty = notes !== savedNotes;

  // When the doctor moves on to another patient, load that visit's notes into the box.
  // (Not on every reload: a reload must never wipe what the doctor is typing.)
  const currentRef = useRef(current);
  currentRef.current = current;
  useEffect(() => {
    const n = currentRef.current?.notes ?? '';
    setNotes(n);
    setSavedNotes(n);
    setNoteMessage('');
  }, [currentId]);

  // Load the history of the current patient.
  useEffect(() => {
    setHistory([]);
    setHistoryError('');
    if (!currentPatientId) return;
    let ignore = false;
    api<{ history: HistoryItem[] }>(`/patients/${currentPatientId}/history`)
      .then((data) => {
        if (!ignore) setHistory(data.history);
      })
      .catch((err) => {
        if (!ignore) setHistoryError(err instanceof Error ? err.message : 'Could not load the history');
      });
    return () => {
      ignore = true;
    };
  }, [currentPatientId]);

  /** Saves the notes. Returns true if saved. */
  const saveNotes = async (): Promise<boolean> => {
    if (!current) return true;
    setNoteMessage('');
    try {
      await api(`/visits/${current.id}/notes`, { method: 'PATCH', body: { notes } });
      setSavedNotes(notes);
      setNoteMessage('Notes saved.');
      return true;
    } catch (err) {
      setNoteMessage(err instanceof Error ? err.message : 'Could not save the notes');
      return false;
    }
  };

  /** Runs an action. Unsaved notes are saved first so they are never lost when the patient changes. */
  const run = async (action: () => Promise<unknown>) => {
    setError('');
    setBusy(true);
    try {
      if (dirty && canWriteNotes) {
        const ok = await saveNotes();
        if (!ok) {
          setError('Your notes could not be saved, so nothing was changed. Please try again.');
          return;
        }
      }
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      await loadVisits();
      setBusy(false);
    }
  };

  const callNext = () => run(() => api('/doctor/call-next', { method: 'POST', body: {} }));

  const changeStatus = (v: DoctorVisit, to: NextStatus) => {
    if (to === 'cancelled' || to === 'no_show') {
      const word = to === 'cancelled' ? 'cancel' : 'mark as no-show';
      if (!window.confirm(`Do you want to ${word} token ${v.tokenNumber} (${v.patient?.name ?? 'patient'})?`)) return;
    }
    return run(() => api(`/visits/${v.id}/status`, { method: 'PATCH', body: { status: to } }));
  };

  const pastVisits = history.filter((h) => h.id !== currentId);

  return (
    <div className="page">
      <Link className="back-link" to="/">← Back to dashboard</Link>
      <h1>Doctor screen</h1>
      <p className="muted">
        {live ? 'Live' : 'Reconnecting...'}
        <button type="button" className="small secondary" onClick={() => loadVisits()} style={{ marginLeft: 8 }}>
          Refresh
        </button>
      </p>

      {error && <div className="error">{error}</div>}

      <div className="card mt">
        <div className="doctor-stats">
          <div className="doctor-stat"><b>{waiting.length}</b>waiting</div>
          <div className="doctor-stat"><b>{called.length}</b>called</div>
          <div className="doctor-stat"><b>{done.length}</b>seen today</div>
        </div>
        <button className="call-next" onClick={callNext} disabled={busy || waiting.length === 0}>
          {waiting.length === 0 ? 'No patients waiting' : `Call next (token ${waiting[0].tokenNumber})`}
        </button>
      </div>

      <div className="card mt">
        {current ? (
          <>
            <h2>
              {current.status === 'in_consultation' && 'With the doctor now'}
              {current.status === 'called' && 'Called: waiting for the patient to come in'}
              {current.status === 'done' && 'Last patient finished'}
            </h2>
            <div className="current-top">
              <div className="current-token">#{current.tokenNumber}</div>
              <div>
                <div className="current-name">{current.patient?.name ?? 'Unknown patient'}</div>
                <div className="muted">
                  {current.patient?.age != null ? `${current.patient.age} years` : 'Age not saved'}
                  {current.patient?.gender ? ` · ${current.patient.gender}` : ''}
                  {current.patient ? ` · ${formatPhone(current.patient.phone)}` : ''}
                </div>
                <span className={`status ${current.status}`}>{STATUS_LABEL[current.status]}</span>
              </div>
            </div>

            <div className="current-actions">
              {current.status === 'called' && (
                <>
                  <button disabled={busy} onClick={() => changeStatus(current, 'in_consultation')}>Start</button>
                  <button className="secondary" disabled={busy} onClick={() => changeStatus(current, 'no_show')}>No-show</button>
                  <button className="danger" disabled={busy} onClick={() => changeStatus(current, 'cancelled')}>Cancel</button>
                </>
              )}
              {current.status === 'in_consultation' && (
                <button disabled={busy} onClick={() => changeStatus(current, 'done')}>Finish</button>
              )}
            </div>

            <label htmlFor="d-notes">Notes (only you and the admin can read these)</label>
            <textarea
              id="d-notes"
              className="notes-box"
              value={notes}
              maxLength={5000}
              disabled={!canWriteNotes}
              placeholder={canWriteNotes ? 'Diagnosis, medicines, advice...' : 'Press Start to begin the consultation and write notes.'}
              onChange={(e) => {
                setNotes(e.target.value);
                setNoteMessage('');
              }}
            />
            <div className="notes-row">
              <button className="small" disabled={busy || !canWriteNotes || !dirty} onClick={async () => {
                  setBusy(true);
                  await saveNotes();
                  setBusy(false);
                }}
              >
                Save notes
              </button>
              {dirty && <span className="muted">Not saved yet</span>}
              {noteMessage && <span className="muted">{noteMessage}</span>}
            </div>

            <h2 className="mt">Earlier visits of this patient</h2>
            {historyError && <div className="error">{historyError}</div>}
            {!historyError && pastVisits.length === 0 && <p className="muted">No earlier visits.</p>}
            {pastVisits.map((h) => (
              <div key={h.id} className="history-item">
                <div className="history-meta">{h.date} · token #{h.tokenNumber} · {h.doctor.name}</div>
                <div className="history-notes">{h.notes ? h.notes : 'No notes were written.'}</div>
              </div>
            ))}
          </>
        ) : (
          <p className="muted">No patient yet today. Press "Call next" when you are ready.</p>
        )}
      </div>

      <div className="card mt">
        <h2>Waiting and called</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Token</th>
                <th>Patient</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {[...called, ...waiting].map((v) => (
                <tr key={v.id}>
                  <td className="token-number">#{v.tokenNumber}</td>
                  <td>{v.patient?.name ?? 'Unknown'}</td>
                  <td><span className={`status ${v.status}`}>{STATUS_LABEL[v.status]}</span></td>
                  <td>
                    <div className="row-actions">
                      {v.status === 'called' && (
                        <button className="small" disabled={busy} onClick={() => changeStatus(v, 'in_consultation')}>Start</button>
                      )}
                      <button className="small secondary" disabled={busy} onClick={() => changeStatus(v, 'no_show')}>No-show</button>
                      <button className="small danger" disabled={busy} onClick={() => changeStatus(v, 'cancelled')}>Cancel</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {called.length + waiting.length === 0 && <p className="muted">Nobody is waiting.</p>}
      </div>
    </div>
  );
}
