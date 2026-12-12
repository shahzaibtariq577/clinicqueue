import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import PrescriptionPanel from '../components/PrescriptionPanel';
import ConsultationPanel from '../components/ConsultationPanel';
import { formatClock, formatDay, formatElapsed, formatSpan, formatWait, waitMinutes } from '../format';
import { useNow, useTodayVisits } from '../hooks/useTodayVisits';
import { HistoryResponse, Visit, VisitStatus } from '../types';
import '../doctor.css';
import '../consultation.css';
import { ConfirmDialog, EmptyState, ErrorBanner, LoadingSkeleton, PageHeader, PatientSummaryCard, StatCard, StatusBadge, useToast } from '../ui';

type NextStatus = Exclude<VisitStatus, 'waiting'>;
interface Pending { visit: Visit; to: 'no_show' | 'cancelled' }

const byToken = (a: Visit, b: Visit) => {
  const rank = (v: Visit) => v.priority === 'emergency' ? 2 : v.priority === 'urgent' ? 1 : 0;
  return rank(b) - rank(a) || (a.queueOrder ?? a.tokenNumber) - (b.queueOrder ?? b.tokenNumber) || a.tokenNumber - b.tokenNumber;
};

/**
 * Live Queue: the doctor's working screen for today.
 * Left: Call next + the doctor's own open queue. Right: the selected patient (actions + notes).
 * Older visits live on their own page (/doctor/history); here only a short peek is shown.
 */
export default function Doctor() {
  const toast = useToast();
  const { visits, loading, error: loadError, live, lastLoaded, reload } = useTodayVisits();
  const now = useNow();

  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  // Notes box for the patient on the right
  const [notes, setNotes] = useState('');
  const [savedNotes, setSavedNotes] = useState('');

  // A short peek at this patient's earlier visits (the full list is on the History page)
  const [peek, setPeek] = useState<HistoryResponse | null>(null);
  const [peekError, setPeekError] = useState('');

  // Sort the day into groups (the server only sends this doctor's own visits of today).
  const waiting = visits.filter((v) => v.status === 'waiting').sort(byToken);
  const called = visits.filter((v) => v.status === 'called').sort(byToken);
  const inConsultation = visits.find((v) => v.status === 'in_consultation') ?? null;
  const done = visits
    .filter((v) => v.status === 'done')
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  const openQueue = [...(inConsultation ? [inConsultation] : []), ...called, ...waiting];

  // The patient on the right: the one the doctor clicked, else in consultation, else called, else the last one finished
  // (so notes can still be written just after pressing Finish).
  const picked = visits.find((v) => v.id === selectedId && v.status !== 'no_show' && v.status !== 'cancelled') ?? null;
  const current: Visit | null = picked ?? inConsultation ?? called[0] ?? done[0] ?? null;
  const currentId = current?.id ?? '';
  const currentPatientId = current?.patient?.id ?? '';
  const canWriteNotes = current?.status === 'in_consultation' || current?.status === 'done';
  const dirty = notes !== savedNotes;
  // True while the prescription form has changes that are not saved yet (reported by PrescriptionPanel).
  const rxDirty = useRef(false);
  const clinicalDirty = useRef(false);

  // When the doctor moves to another patient, load that visit's notes into the box.
  // (Not on every reload: a reload must never wipe what the doctor is typing.)
  const currentRef = useRef(current);
  currentRef.current = current;
  useEffect(() => {
    const n = currentRef.current?.notes ?? '';
    setNotes(n);
    setSavedNotes(n);
  }, [currentId]);

  // Peek at the history of the current patient (this doctor's own visits).
  useEffect(() => {
    setPeek(null);
    setPeekError('');
    if (!currentPatientId) return;
    let ignore = false;
    api<HistoryResponse>(`/patients/${currentPatientId}/history?pageSize=4`)
      .then((data) => !ignore && setPeek(data))
      .catch((err) => !ignore && setPeekError(err instanceof Error ? err.message : 'Could not load earlier visits'));
    return () => {
      ignore = true;
    };
  }, [currentPatientId]);

  /** Saves the notes. Returns true if saved. */
  const saveNotes = async (): Promise<boolean> => {
    if (!current) return true;
    try {
      await api(`/visits/${current.id}/notes`, { method: 'PATCH', body: { notes } });
      setSavedNotes(notes);
      await reload();
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not save the notes');
      return false;
    }
  };

  /** Runs an action. Unsaved notes are saved first so they are never lost when the patient changes. */
  const run = async (action: () => Promise<unknown>, success?: string): Promise<boolean> => {
    setActionError('');
    setBusy(true);
    try {
      if (dirty && canWriteNotes) {
        const ok = await saveNotes();
        if (!ok) return false;
      }
      await action();
      if (success) toast.success(success);
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Something went wrong');
      return false;
    } finally {
      await reload();
      setBusy(false);
    }
  };

  const callNext = () => run(async () => {
    const result = await api<{ visit: Visit }>('/doctor/call-next', { method: 'POST', body: {} });
    setSelectedId(result.visit.id);
  }, 'Next patient called.');

  const setStatus = (v: Visit, to: NextStatus, success: string) =>
    run(() => api(`/visits/${v.id}/status`, { method: 'PATCH', body: { status: to } }), success);

  const confirmPending = async () => {
    if (!pending) return;
    const { visit, to } = pending;
    await setStatus(
      visit,
      to,
      to === 'cancelled' ? `Token ${visit.tokenNumber} cancelled.` : `Token ${visit.tokenNumber} marked as no-show.`
    );
    setPending(null); // if it failed, the error is shown at the top of the page
  };

  /** Switches the right-hand side to another patient; unsaved notes are saved first. */
  const select = async (id: string) => {
    if (id === currentId) return;
    if (rxDirty.current && !window.confirm('The prescription is not saved. Leave without saving?')) return;
    if (clinicalDirty.current && !window.confirm('The clinical record has unsaved changes. Leave without saving?')) return;
    if (dirty && canWriteNotes) {
      setBusy(true);
      const ok = await saveNotes();
      setBusy(false);
      if (!ok) return;
    }
    setActionError('');
    setSelectedId(id);
  };

  const onSaveClick = async () => {
    setActionError('');
    setBusy(true);
    const ok = await saveNotes();
    setBusy(false);
    if (ok) toast.success('Notes saved.');
  };

  const known = !loading && !loadError;
  const show = (n: number) => (known ? n : '–');
  const pastVisits = (peek?.history ?? []).filter((h) => h.id !== currentId).slice(0, 3);

  return (
    <div className="page">
      <PageHeader
        title="Live Queue"
        subtitle="Your patients for today. Call the next patient, run the consultation and write notes."
        actions={
          <>
            <span className={`live-note ${live ? 'on' : ''}`}>
              {live ? 'Live' : `Not live · last refreshed ${lastLoaded ? formatClock(lastLoaded.toISOString()) : '-'}`}
            </span>
            <button type="button" className="small secondary" onClick={() => reload()}>Refresh</button>
          </>
        }
      />

      {loadError && <ErrorBanner message={loadError} onRetry={reload} />}
      {actionError && <ErrorBanner message={actionError} />}

      <div className="stat-grid mt-sm">
        <StatCard label="Waiting" value={show(waiting.length)} tone="warning" />
        <StatCard label="Called" value={show(called.length)} />
        <StatCard label="In consultation" value={show(inConsultation ? 1 : 0)} />
        <StatCard label="Seen today" value={show(done.length)} tone="success" />
      </div>

      <div className="doctor-layout">
        {/* ---------- Left: call next + queue ---------- */}
        <section className="card doctor-queue" aria-label="Queue">
          <button type="button" className="call-next" onClick={callNext} disabled={busy || waiting.length === 0}>
            {waiting.length === 0 ? 'No patients waiting' : `Call next (token ${waiting[0].tokenNumber})`}
          </button>

          <h2 className="mt">Queue ({openQueue.length})</h2>
          {loading && visits.length === 0 ? (
            <LoadingSkeleton lines={4} />
          ) : openQueue.length === 0 ? (
            <EmptyState title="Nobody is waiting" text="New tokens from the front desk appear here." />
          ) : (
            <ul className="queue-list">
              {openQueue.map((v) => (
                <li key={v.id} className={`queue-row ${v.id === currentId ? 'selected' : ''}`}>
                  <button
                    type="button"
                    className="queue-pick"
                    onClick={() => select(v.id)}
                    disabled={busy}
                    aria-current={v.id === currentId ? 'true' : undefined}
                  >
                    <span className="token-number">#{v.tokenNumber}</span>
                    <span className="queue-name">
                      {v.patient?.name ?? 'Unknown'}
                      {v.priority && v.priority !== 'normal' && <span className="priority-flag">{v.priority.toUpperCase()}</span>}
                      <span className="muted">
                        {v.status === 'waiting'
                          ? `Waiting ${formatWait(waitMinutes(v, now))}`
                          : v.status === 'called'
                            ? `Called ${formatClock(v.calledAt)}`
                            : v.status === 'in_consultation'
                              ? `Started ${formatClock(v.startedAt)} · ${formatElapsed(v.startedAt, now)} elapsed`
                              : `Started ${formatClock(v.startedAt)}`}
                      </span>
                    </span>
                    <StatusBadge status={v.status} />
                  </button>
                  {v.status === 'called' && (
                    <button
                      type="button"
                      className="small"
                      disabled={busy}
                      onClick={() => setStatus(v, 'in_consultation', `Consultation started for token ${v.tokenNumber}.`)}
                    >
                      Start
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ---------- Right: the selected patient ---------- */}
        <section className="card doctor-work" aria-label="Current patient">
          {!current ? (
            <EmptyState
              title="No patient selected"
              text={waiting.length > 0 ? 'Press "Call next" when you are ready.' : 'When a patient is called, their details and notes appear here.'}
            />
          ) : (
            <>
              <h2>
                {current.status === 'in_consultation' && 'With the doctor now'}
                {current.status === 'called' && 'Called: waiting for the patient to come in'}
                {current.status === 'waiting' && 'Waiting in the queue'}
                {current.status === 'done' && 'Last patient finished'}
              </h2>

              <PatientSummaryCard
                name={current.patient?.name ?? 'Unknown patient'}
                phone={current.patient?.phone}
                age={current.patient?.age}
                gender={current.patient?.gender}
                tokenNumber={current.tokenNumber}
                aside={<StatusBadge status={current.status} />}
              />

              <p className="muted mt-sm">
                Created {formatClock(current.createdAt)}
                {current.calledAt && ` · Called ${formatClock(current.calledAt)}`}
                {current.startedAt && ` · Started ${formatClock(current.startedAt)}`}
                {current.status === 'in_consultation' && ` · Consultation duration ${formatElapsed(current.startedAt, now)}`}
                {current.status === 'done' && current.startedAt && current.completedAt && ` · Consultation duration ${formatSpan(current.startedAt, current.completedAt)}`}
                {current.completedAt && ` · Finished ${formatClock(current.completedAt)}`}
              </p>

              <div className="current-actions">
                {current.status === 'called' && (
                  <button type="button" disabled={busy} onClick={() => setStatus(current, 'in_consultation', `Consultation started for token ${current.tokenNumber}.`)}>
                    Start consultation
                  </button>
                )}
                {current.status === 'in_consultation' && (
                  <button type="button" disabled={busy} onClick={() => setStatus(current, 'done', `Consultation finished for token ${current.tokenNumber}.`)}>
                    Finish consultation
                  </button>
                )}
                {(current.status === 'called' || current.status === 'waiting') && (
                  <>
                    <button type="button" className="secondary" disabled={busy} onClick={() => setPending({ visit: current, to: 'no_show' })}>No-show</button>
                    <button type="button" className="danger" disabled={busy} onClick={() => setPending({ visit: current, to: 'cancelled' })}>Cancel token</button>
                  </>
                )}
              </div>

              {canWriteNotes && <ConsultationPanel key={`clinical-${current.id}`} visitId={current.id} initial={current.consultation}
                onDirtyChange={(d) => { clinicalDirty.current = d; }} />}

              <label htmlFor="d-notes">Additional consultation notes <span className="opt">(not visible to the front desk)</span></label>
              <textarea
                id="d-notes"
                className="notes-box"
                value={notes}
                maxLength={5000}
                disabled={!canWriteNotes}
                placeholder={
                  canWriteNotes
                    ? 'Diagnosis, medicines, advice...'
                    : current.status === 'waiting'
                      ? 'Call this patient first.'
                      : 'Press "Start consultation" to begin and write notes.'
                }
                onChange={(e) => setNotes(e.target.value)}
              />
              <div className="notes-row">
                <button type="button" className="small" disabled={busy || !canWriteNotes || !dirty} onClick={onSaveClick}>Save notes</button>
                {dirty && <span className="muted">Not saved yet</span>}
              </div>

              {canWriteNotes && (
                <PrescriptionPanel key={current.id} visitId={current.id} onDirtyChange={(d) => { rxDirty.current = d; }} />
              )}

              <div className="peek">
                <div className="peek-head">
                  <h3>Earlier visits (yours)</h3>
                  {currentPatientId && <Link to={`/doctor/history?patientId=${currentPatientId}`}>Open full history →</Link>}
                </div>
                {peekError && <p className="muted">{peekError}</p>}
                {!peekError && !peek && <p className="muted">Loading...</p>}
                {!peekError && peek && pastVisits.length === 0 && (
                  <p className="muted">
                    No earlier visits with you.
                    {peek.otherDoctorsVisits > 0 &&
                      ` Other doctors saw this patient ${peek.otherDoctorsVisits} time(s); open the full history to view them.`}
                  </p>
                )}
                {pastVisits.map((h) => (
                  <div key={h.id} className="peek-item">
                    <div className="muted">{formatDay(h.date)} · token #{h.tokenNumber}</div>
                    <div className="peek-notes">{h.notes.trim() ? h.notes : 'No notes were written.'}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={pending !== null}
        danger
        busy={busy}
        title={pending?.to === 'cancelled' ? 'Cancel this token?' : 'Mark as no-show?'}
        message={
          pending ? (
            <>
              Token <b>#{pending.visit.tokenNumber}</b> ({pending.visit.patient?.name ?? 'patient'}) will be{' '}
              {pending.to === 'cancelled' ? 'cancelled' : 'marked as a no-show'} and leave your queue.
            </>
          ) : null
        }
        confirmLabel={pending?.to === 'cancelled' ? 'Cancel token' : 'Mark as no-show'}
        cancelLabel="Keep it"
        onConfirm={confirmPending}
        onCancel={() => !busy && setPending(null)}
      />
    </div>
  );
}
