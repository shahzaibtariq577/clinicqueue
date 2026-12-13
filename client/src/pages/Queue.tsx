import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { formatClock, formatElapsed, formatPhone, formatSpan, formatWait, isWhatsAppPhone, STATUS_LABEL, waitMinutes, whatsappLink } from '../format';
import { useAuth } from '../AuthContext';
import { useNow, useTodayVisits } from '../hooks/useTodayVisits';
import { Doctor, Patient, Visit, VisitStatus } from '../types';
import '../phase5.css';
import { Column, ConfirmDialog, DataTable, FormField, PageHeader, StatusBadge, useToast } from '../ui';

type NextStatus = Exclude<VisitStatus, 'waiting'>;

// Which buttons to show for each status. Only doctors call, start and finish (on their own screen),
// so the receptionist and admin only get Cancel and No-show here.
const ACTIONS: Record<VisitStatus, { to: NextStatus; label: string; style: string }[]> = {
  waiting: [
    { to: 'no_show', label: 'No-show', style: 'secondary' },
    { to: 'cancelled', label: 'Cancel', style: 'danger' },
  ],
  called: [
    { to: 'no_show', label: 'No-show', style: 'secondary' },
    { to: 'cancelled', label: 'Cancel', style: 'danger' },
  ],
  in_consultation: [],
  done: [],
  no_show: [],
  cancelled: [],
};

interface Pending { visit: Visit; to: 'no_show' | 'cancelled' }
interface Created { token: number; patient: string; doctor: string }
interface QueueHistoryItem { action: string; actorName: string; actorRole: string; at: string; reason: string; from: string | null; to: string | null }

export default function Queue() {
  const { clinic } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const now = useNow();

  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [doctorFilter, setDoctorFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const { visits, loading, error: listError, live, lastLoaded, reload } = useTodayVisits(doctorFilter);

  // "Create token" form
  const [patientSearch, setPatientSearch] = useState('');
  const [matches, setMatches] = useState<Patient[]>([]);
  const [selected, setSelected] = useState<Patient | null>(null);
  const [doctorId, setDoctorId] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);

  // Cancel / No-show confirmation
  const [pending, setPending] = useState<Pending | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [historyFor, setHistoryFor] = useState<Visit | null>(null);
  const [historyItems, setHistoryItems] = useState<QueueHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Load the list of doctors once.
  useEffect(() => {
    api<{ doctors: Doctor[] }>('/doctors')
      .then((data) => {
        setDoctors(data.doctors);
        if (data.doctors.length === 1) setDoctorId(data.doctors[0].id);
      })
      .catch((err) => setFormError(err instanceof Error ? err.message : 'Could not load doctors'));
  }, []);

  // Coming from the Patients page ("Create token" button): pre-select that patient.
  useEffect(() => {
    const id = params.get('patientId');
    if (!id) return;
    api<{ patient: Patient }>(`/patients/${id}`)
      .then((d) => setSelected(d.patient))
      .catch(() => toast.error('Could not find that patient.'))
      .finally(() => {
        params.delete('patientId');
        setParams(params, { replace: true });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Search patients while the receptionist types.
  useEffect(() => {
    const q = patientSearch.trim();
    if (selected || q.length < 2) {
      setMatches([]);
      return;
    }
    let ignore = false;
    const timer = setTimeout(async () => {
      try {
        const data = await api<{ patients: Patient[] }>(`/patients?search=${encodeURIComponent(q)}`);
        if (!ignore) setMatches(data.patients);
      } catch {
        if (!ignore) setMatches([]);
      }
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [patientSearch, selected]);

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!selected) return setFormError('Choose a saved patient from the list first.');
    if (!doctorId) return setFormError('Choose a doctor.');
    setFormError('');
    setCreated(null);
    setBusy(true);
    try {
      const data = await api<{ visit: Visit }>('/visits', { method: 'POST', body: { patientId: selected.id, doctorId } });
      const doc = doctors.find((d) => d.id === doctorId);
      setCreated({ token: data.visit.tokenNumber, patient: selected.name, doctor: doc?.name ?? '' });
      toast.success(`Token ${data.visit.tokenNumber} created for ${selected.name}.`);
      setSelected(null);
      setPatientSearch('');
      await reload();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create the token');
    } finally {
      setBusy(false);
    }
  };

  // The public link for a patient. Works for everyone, no login needed.
  const patientLink = (v: Visit) => `${window.location.origin}/t/${v.trackingId}`;

  // The message the receptionist sends on WhatsApp. Simple English, with the patient's own link.
  const whatsappMessage = (v: Visit) => {
    const doctor = v.doctor ? ` for Dr. ${v.doctor.name.replace(/^dr\.?\s+/i, '')}` : '';
    const template = clinic?.settings?.notifications?.whatsappTemplates?.tokenUpdate;
    const fallback = `Hello {patientName}, your token number is #{tokenNumber}${doctor}.\nYou can see your place in the queue live here:\n{trackingLink}`;
    return (template?.trim() || fallback).replaceAll('{patientName}', v.patient?.name ?? '').replaceAll('{tokenNumber}', String(v.tokenNumber)).replaceAll('{doctorName}', v.doctor?.name ?? '').replaceAll('{clinicName}', clinic?.name ?? 'the clinic').replaceAll('{trackingLink}', patientLink(v));
  };

  const copyLink = async (v: Visit) => {
    try {
      await navigator.clipboard.writeText(patientLink(v));
      toast.success(`Link for token ${v.tokenNumber} (${v.patient?.name ?? 'patient'}) copied.`);
    } catch {
      // If the browser blocks copying, show the link so it can be copied by hand.
      window.prompt('Copy this patient link (Ctrl+C):', patientLink(v));
    }
  };

  const confirmAction = async () => {
    if (!pending) return;
    setActionBusy(true);
    try {
      await api(`/visits/${pending.visit.id}/status`, { method: 'PATCH', body: { status: pending.to } });
      toast.success(`Token ${pending.visit.tokenNumber} was ${pending.to === 'cancelled' ? 'cancelled' : 'marked as no-show'}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not change the status');
    } finally {
      setActionBusy(false);
      setPending(null);
      await reload();
    }
  };

  const shown = useMemo(() => (statusFilter ? visits.filter((v) => v.status === statusFilter) : visits), [visits, statusFilter]);

  const manageQueue = async (v: Visit, path: 'reorder' | 'priority' | 'transfer', body: Record<string, string>) => {
    try {
      await api(`/visits/${v.id}/${path}`, { method: 'PATCH', body });
      toast.success(path === 'reorder' ? 'Queue position updated.' : path === 'transfer' ? 'Patient transferred.' : 'Priority updated.');
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Queue update failed');
    }
  };

  const askReason = (action: string) => window.prompt(`Reason for ${action} (required):`, '')?.trim() ?? '';

  const showHistory = async (v: Visit) => {
    setHistoryFor(v); setHistoryLoading(true); setHistoryItems([]);
    try { const result = await api<{ history: QueueHistoryItem[] }>(`/visits/${v.id}/history`); setHistoryItems(result.history); }
    catch (err) { toast.error(err instanceof Error ? err.message : 'Could not load queue history'); }
    finally { setHistoryLoading(false); }
  };

  const columns: Column<Visit>[] = [
    { key: 'token', header: 'Token', render: (v) => <span className="token-number">#{v.tokenNumber}</span> },
    {
      key: 'patient',
      header: 'Patient',
      render: (v) => (
        <>
          {v.patient?.name ?? 'Unknown'}
          {v.patient && <div className="muted">{formatPhone(v.patient.phone)}</div>}
        </>
      ),
    },
    { key: 'doctor', header: 'Doctor', render: (v) => v.doctor?.name ?? 'Unknown' },
    { key: 'priority', header: 'Priority', render: (v) => (v.priority ?? 'normal').toUpperCase() },
    { key: 'created', header: 'Created', render: (v) => formatClock(v.createdAt) },
    { key: 'wait', header: 'Wait time', render: (v) => formatWait(waitMinutes(v, now)) },
    {
      key: 'consultation',
      header: 'Consultation',
      render: (v) => v.status === 'in_consultation'
        ? `${formatElapsed(v.startedAt, now)} elapsed`
        : v.status === 'done' && v.startedAt && v.completedAt
          ? formatSpan(v.startedAt, v.completedAt)
          : '-',
    },
    { key: 'status', header: 'Status', render: (v) => <StatusBadge status={v.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      render: (v) => (
        <div className="row-actions">
          {v.status === 'waiting' && <>
            <button type="button" className="small secondary" onClick={() => { const reason = askReason('moving this patient up'); if (reason.length >= 3) void manageQueue(v, 'reorder', { direction: 'up', reason }); else if (reason) toast.error('Please enter at least 3 characters.'); }}>Move up</button>
            <button type="button" className="small secondary" onClick={() => { const reason = askReason('moving this patient down'); if (reason.length >= 3) void manageQueue(v, 'reorder', { direction: 'down', reason }); else if (reason) toast.error('Please enter at least 3 characters.'); }}>Move down</button>
            <select aria-label={`Priority for token ${v.tokenNumber}`} value={v.priority ?? 'normal'} onChange={(e) => { const reason = askReason('changing priority'); if (reason.length >= 3) void manageQueue(v, 'priority', { priority: e.target.value, reason }); else if (reason) toast.error('Please enter at least 3 characters.'); }}>
              <option value="normal">Normal</option><option value="urgent">Urgent</option><option value="emergency">Emergency</option>
            </select>
            <select aria-label={`Transfer token ${v.tokenNumber} to doctor`} value="" onChange={(e) => { const target = e.target.value; if (!target) return; const reason = askReason('transferring this patient'); if (reason.length >= 3) void manageQueue(v, 'transfer', { doctorId: target, reason }); else if (reason) toast.error('Please enter at least 3 characters.'); e.currentTarget.value = ''; }}>
              <option value="">Transfer to doctor…</option>{doctors.filter((d) => d.id !== v.doctor?.id).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </>}
          <button type="button" className="small secondary" onClick={() => void showHistory(v)}>History</button>
          <a className="btn small secondary" href={`/t/${v.trackingId}`} target="_blank" rel="noopener noreferrer">Patient page</a>
          <button type="button" className="small secondary" onClick={() => copyLink(v)}>Copy link</button>
          {clinic?.settings?.notifications?.whatsappQueueUpdates !== false && v.patient && isWhatsAppPhone(v.patient.phone) && (v.status === 'waiting' || v.status === 'called') && (
            <a className="whatsapp" href={whatsappLink(v.patient.phone, whatsappMessage(v))} target="_blank" rel="noopener noreferrer">
              WhatsApp
            </a>
          )}
          {ACTIONS[v.status].map((a) => (
            <button key={a.to} type="button" className={`small ${a.style}`} onClick={() => setPending({ visit: v, to: a.to as 'no_show' | 'cancelled' })}>
              {a.label}
            </button>
          ))}
        </div>
      ),
    },
  ];

  const pendingName = pending?.visit.patient?.name ?? 'this patient';
  const isCancel = pending?.to === 'cancelled';

  return (
    <div className="page">
      <PageHeader title="Tokens and queue" subtitle="Create a token for a patient. The doctor calls, starts and finishes each patient on the doctor screen." />
      {clinic?.id && <p><a className="btn secondary" href={`/display/${clinic.id}`} target="_blank" rel="noopener noreferrer">Open waiting-room TV display</a></p>}

      <section className="card" aria-labelledby="create-title">
        <h2 id="create-title">Create a token</h2>
        <form onSubmit={onCreate} noValidate>
          <div className="form-grid token-form">
            <div className="field">
              <label htmlFor="q-patient">Patient<span className="req" aria-hidden="true"> *</span></label>
              {selected ? (
                <div className="selected-box">
                  <span>
                    <strong>{selected.name}</strong> · {formatPhone(selected.phone)}
                  </span>
                  <button type="button" className="small secondary" onClick={() => setSelected(null)}>Change</button>
                </div>
              ) : (
                <>
                  <input
                    id="q-patient"
                    placeholder="Type a name or phone number"
                    value={patientSearch}
                    onChange={(e) => setPatientSearch(e.target.value)}
                    autoComplete="off"
                  />
                  {matches.length > 0 && (
                    <div className="match-list">
                      {matches.map((p) => (
                        <button type="button" key={p.id} className="match-item" onClick={() => setSelected(p)}>
                          {p.name} · {formatPhone(p.phone)}
                        </button>
                      ))}
                    </div>
                  )}
                  {patientSearch.trim().length >= 2 && matches.length === 0 && (
                    <p className="muted mt-sm">
                      No patient found. <Link to="/patients?new=1">Add the patient first</Link>.
                    </p>
                  )}
                </>
              )}
            </div>
            <FormField label="Doctor" htmlFor="q-doctor" required>
              <select value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
                <option value="">Choose a doctor</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                    {d.speciality ? ` (${d.speciality})` : ''}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          {doctors.length === 0 && <p className="muted mt-sm">No doctors yet. The admin must add a doctor in Staff accounts.</p>}
          {formError && <div className="error" role="alert">{formError}</div>}
          <div className="mt">
            <button type="submit" disabled={busy}>{busy ? 'Creating...' : 'Create token'}</button>
          </div>
        </form>

        {created && (
          <div className="token-created" role="status">
            <span className="token-big">#{created.token}</span>
            <span>
              <strong>{created.patient}</strong>
              {created.doctor && <> · Doctor: {created.doctor}</>}
              <br />
              <span className="muted">Token created. Use Copy link or WhatsApp in the queue below to send the patient their page.</span>
            </span>
            <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setCreated(null)}>×</button>
          </div>
        )}
      </section>

      <section className="card mt" aria-labelledby="queue-title">
        <div className="toolbar">
          <div>
            <h2 id="queue-title">Today's queue</h2>
            <span className={`live-note ${live ? 'on' : ''}`}>
              {live ? 'Live' : `Not live · last refreshed ${lastLoaded ? formatClock(lastLoaded.toISOString()) : '-'}`}
            </span>
            <button type="button" className="small secondary" onClick={() => reload()} style={{ marginLeft: 8 }}>Refresh</button>
          </div>
          <div className="filters">
            <div>
              <label htmlFor="q-filter">Doctor</label>
              <select id="q-filter" value={doctorFilter} onChange={(e) => setDoctorFilter(e.target.value)}>
                <option value="">All doctors</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="q-status">Status</label>
              <select id="q-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All statuses</option>
                {(Object.keys(STATUS_LABEL) as VisitStatus[]).map((s) => (
                  <option key={s} value={s}>{STATUS_LABEL[s]}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="status-counts mt" role="group" aria-label="Filter by status">
          {(Object.keys(STATUS_LABEL) as VisitStatus[]).map((s) => (
            <button key={s} type="button" className="small secondary" aria-pressed={statusFilter === s} onClick={() => setStatusFilter(statusFilter === s ? '' : s)}>
              {STATUS_LABEL[s]} <strong>{visits.filter((v) => v.status === s).length}</strong>
            </button>
          ))}
        </div>

        <div className="mt">
          <DataTable
            columns={columns}
            rows={shown}
            rowKey={(v) => v.id}
            loading={loading}
            error={listError}
            onRetry={reload}
            caption="Today's queue"
            empty={
              statusFilter || doctorFilter
                ? { title: 'No tokens match these filters', text: 'Change the doctor or status filter to see more.' }
                : { title: 'No tokens yet today', text: 'Create a token above when a patient arrives.' }
            }
          />
        </div>
      </section>

      {historyFor && <section className="card mt" aria-labelledby="queue-history-title">
        <div className="toolbar"><h2 id="queue-history-title">History · Token #{historyFor.tokenNumber}</h2><button type="button" className="small secondary" onClick={() => setHistoryFor(null)}>Close</button></div>
        {historyLoading ? <p>Loading history…</p> : historyItems.length === 0 ? <p className="muted">No recorded queue changes for this token yet.</p> : <ol className="history-list">
          {historyItems.map((item, i) => <li key={`${item.at}-${i}`}><strong>{item.action.replace('_', ' ')}</strong> · {item.actorName} ({item.actorRole})<div className="muted">{new Date(item.at).toLocaleString()}</div><div>{item.reason}</div>{(item.from || item.to) && <div className="muted">{item.from ?? '—'} → {item.to ?? '—'}</div>}</li>)}
        </ol>}
      </section>}

      <ConfirmDialog
        open={!!pending}
        danger
        busy={actionBusy}
        title={isCancel ? `Cancel token ${pending?.visit.tokenNumber}?` : `Mark token ${pending?.visit.tokenNumber} as no-show?`}
        message={
          isCancel
            ? `${pendingName} will be removed from the queue and the doctor will no longer see this token. This cannot be undone.`
            : `${pendingName} did not come when called. The token will be closed and the patient leaves the queue. This cannot be undone.`
        }
        confirmLabel={isCancel ? 'Yes, cancel token' : 'Yes, mark no-show'}
        cancelLabel="Keep token"
        onConfirm={confirmAction}
        onCancel={() => !actionBusy && setPending(null)}
      />
    </div>
  );
}
