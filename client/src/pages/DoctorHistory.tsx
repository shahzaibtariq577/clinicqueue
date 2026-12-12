import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { formatClock, formatDate, formatDay, formatPhone, formatSpan } from '../format';
import { useDebounced } from '../hooks/useDebounced';
import { HistoryEntry, HistoryResponse, Patient } from '../types';
import '../doctor.css';
import { Drawer, EmptyState, ErrorBanner, LoadingSkeleton, PageHeader, Pagination, SearchInput } from '../ui';

const PAGE_SIZE = 10;
const MIN_SEARCH = 2;

/**
 * Patient History: search any patient of the clinic, see the profile and a timeline of finished visits.
 * This page never calls patients or changes visits, so it has no "Call next".
 * A doctor sees their own visits by default; a switch adds other doctors' visits (marked with the doctor's name).
 */
export default function DoctorHistory() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const patientId = params.get('patientId') ?? '';

  // ----- search -----
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query.trim(), 300);
  const [results, setResults] = useState<Patient[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchTick, setSearchTick] = useState(0);

  useEffect(() => {
    if (debounced.length < MIN_SEARCH) {
      setResults([]);
      setSearchError('');
      setSearching(false);
      return;
    }
    let ignore = false;
    setSearching(true);
    setSearchError('');
    api<{ patients: Patient[] }>(`/patients?search=${encodeURIComponent(debounced)}`)
      .then((d) => !ignore && setResults(d.patients))
      .catch((err) => !ignore && setSearchError(err instanceof Error ? err.message : 'Search failed'))
      .finally(() => !ignore && setSearching(false));
    return () => {
      ignore = true;
    };
  }, [debounced, searchTick]);

  // ----- the chosen patient -----
  const [patient, setPatient] = useState<Patient | null>(null);
  const [patientError, setPatientError] = useState('');
  const [includeOthers, setIncludeOthers] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyTick, setHistoryTick] = useState(0);
  const [openVisit, setOpenVisit] = useState<HistoryEntry | null>(null);

  // A new patient starts again on page 1 and with "only my visits" (the private default).
  useEffect(() => {
    setPage(1);
    setIncludeOthers(false);
    setOpenVisit(null);
  }, [patientId]);

  useEffect(() => {
    setPatient(null);
    setPatientError('');
    if (!patientId) return;
    let ignore = false;
    api<{ patient: Patient }>(`/patients/${patientId}`)
      .then((d) => !ignore && setPatient(d.patient))
      .catch((err) => !ignore && setPatientError(err instanceof Error ? err.message : 'Could not load the patient'));
    return () => {
      ignore = true;
    };
  }, [patientId]);

  const scope = includeOthers ? 'all' : 'mine';
  useEffect(() => {
    setData(null);
    setHistoryError('');
    if (!patientId) return;
    let ignore = false;
    setHistoryLoading(true);
    api<HistoryResponse>(`/patients/${patientId}/history?page=${page}&pageSize=${PAGE_SIZE}&scope=${scope}`)
      .then((d) => !ignore && setData(d))
      .catch((err) => !ignore && setHistoryError(err instanceof Error ? err.message : 'Could not load the history'))
      .finally(() => !ignore && setHistoryLoading(false));
    return () => {
      ignore = true;
    };
  }, [patientId, page, scope, historyTick]);

  const choose = (p: Patient) => setParams({ patientId: p.id });
  const clearPatient = () => setParams({});

  const myId = user?.id ?? '';
  const details = patient
    ? [patient.age != null ? `${patient.age} years` : 'Age not saved', patient.gender ?? '', formatPhone(patient.phone)]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <div className="page">
      <PageHeader
        title="Patient History"
        subtitle="Look up a patient and read their earlier visits and notes. To see today's patients, use the Live Queue."
      />

      <div className="history-layout">
        {/* ---------- Left: search ---------- */}
        <section className="card history-search" aria-label="Find a patient">
          <h2>Find a patient</h2>
          <SearchInput value={query} onChange={setQuery} placeholder="Name or phone number" label="Search patients by name or phone" />

          <div className="mt-sm">
            {debounced.length < MIN_SEARCH ? (
              <p className="muted">Type at least {MIN_SEARCH} characters of a name or phone number.</p>
            ) : searchError ? (
              <ErrorBanner message={searchError} onRetry={() => setSearchTick((t) => t + 1)} />
            ) : searching && results.length === 0 ? (
              <LoadingSkeleton lines={3} />
            ) : results.length === 0 ? (
              <EmptyState title="No patients found" text={`Nothing matches "${debounced}". Check the spelling or try the phone number.`} />
            ) : (
              <>
                <ul className="pick-list">
                  {results.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        className={`pick-item ${p.id === patientId ? 'selected' : ''}`}
                        onClick={() => choose(p)}
                        aria-current={p.id === patientId ? 'true' : undefined}
                      >
                        <b>{p.name}</b>
                        <span className="muted">
                          {formatPhone(p.phone)}
                          {p.age != null && ` · ${p.age} yrs`}
                          {p.gender && ` · ${p.gender}`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {results.length >= 50 && <p className="muted mt-sm">Showing the first 50 matches. Type more to narrow the list.</p>}
              </>
            )}
          </div>
        </section>

        {/* ---------- Right: profile + timeline ---------- */}
        <section className="history-main" aria-label="Patient record">
          {!patientId ? (
            <div className="card">
              <EmptyState title="No patient selected" text="Search on the left and choose a patient to see their history." />
            </div>
          ) : patientError ? (
            <div className="card">
              <ErrorBanner message={patientError} />
              <button type="button" className="small secondary mt-sm" onClick={clearPatient}>Choose another patient</button>
            </div>
          ) : (
            <>
              <div className="card profile-head">
                {patient ? (
                  <>
                    <div className="profile-main">
                      <span className="avatar big" aria-hidden="true">{patient.name.slice(0, 1).toUpperCase()}</span>
                      <div>
                        <h2 className="profile-name">{patient.name}</h2>
                        <div className="muted">{details}</div>
                        <div className="muted">Registered {formatDate(patient.createdAt)}</div>
                      </div>
                    </div>
                    <button type="button" className="small secondary" onClick={clearPatient}>Close record</button>
                  </>
                ) : (
                  <LoadingSkeleton lines={2} />
                )}
              </div>

              <div className="card mt">
                <div className="toolbar">
                  <div>
                    <h2>Visit timeline</h2>
                    <span className="muted">
                      {data
                        ? `${data.total} finished visit${data.total === 1 ? '' : 's'}${data.scope === 'mine' ? ' with you' : ' in this clinic'}`
                        : 'Loading...'}
                    </span>
                  </div>
                  <label className="check-row">
                    <input type="checkbox" checked={includeOthers} onChange={(e) => { setIncludeOthers(e.target.checked); setPage(1); }} />
                    <span>
                      Include visits by other doctors
                      {data && data.scope === 'mine' && data.otherDoctorsVisits > 0 && (
                        <span className="muted"> ({data.otherDoctorsVisits} hidden)</span>
                      )}
                    </span>
                  </label>
                </div>

                {includeOthers && (
                  <p className="notice mt-sm">
                    You are also reading notes written by other doctors. Their visits are marked with the doctor's name.
                  </p>
                )}

                <div className="mt">
                  {historyError ? (
                    <ErrorBanner message={historyError} onRetry={() => setHistoryTick((t) => t + 1)} />
                  ) : historyLoading && !data ? (
                    <LoadingSkeleton lines={5} />
                  ) : data && data.history.length === 0 ? (
                    <EmptyState
                      title="No earlier visits"
                      text={
                        data.scope === 'mine' && data.otherDoctorsVisits > 0
                          ? `You have not finished a visit with this patient. Other doctors have ${data.otherDoctorsVisits}; switch on "Include visits by other doctors" to read them.`
                          : 'This patient has no finished visits yet.'
                      }
                    />
                  ) : (
                    data && (
                      <ol className="timeline">
                        {data.history.map((h) => {
                          const mine = h.doctor.id === myId;
                          return (
                            <li key={h.id} className={`timeline-item ${mine ? 'mine' : 'other'}`}>
                              <span className="tl-dot" aria-hidden="true" />
                              <div className="visit-card">
                                <div className="visit-top">
                                  <b>{formatDay(h.date)}</b>
                                  <span className="muted">Token #{h.tokenNumber}</span>
                                  <span className={`doctor-chip ${mine ? 'mine' : 'other'}`}>
                                    {mine ? 'Your visit' : `Seen by ${h.doctor.name}`}
                                  </span>
                                  <span className="muted visit-time">
                                    {formatClock(h.startedAt)} to {formatClock(h.completedAt)}
                                  </span>
                                </div>
                                <p className="visit-notes">{h.notes.trim() ? h.notes : 'No notes were written.'}</p>
                                <button type="button" className="small secondary" onClick={() => setOpenVisit(h)}>View full record</button>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    )
                  )}
                </div>

                {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPageChange={setPage} />}
              </div>
            </>
          )}
        </section>
      </div>

      <Drawer open={openVisit !== null} title="Visit record" onClose={() => setOpenVisit(null)}>
        {openVisit && (
          <>
            <p className="notice">This is a past visit, not today's consultation.</p>
            {openVisit.doctor.id !== myId && (
              <p className="notice warn mt-sm">Recorded by another doctor: <b>{openVisit.doctor.name}</b>.</p>
            )}
            <dl className="record-list">
              <dt>Patient</dt><dd>{patient?.name ?? '-'}</dd>
              <dt>Date</dt><dd>{formatDay(openVisit.date)}</dd>
              <dt>Token</dt><dd>#{openVisit.tokenNumber}</dd>
              <dt>Doctor</dt><dd>{openVisit.doctor.name}{openVisit.doctor.id === myId ? ' (you)' : ''}</dd>
              <dt>Started</dt><dd>{formatClock(openVisit.startedAt)}</dd>
              <dt>Finished</dt><dd>{formatClock(openVisit.completedAt)}</dd>
              <dt>Consultation time</dt><dd>{formatSpan(openVisit.startedAt, openVisit.completedAt)}</dd>
            </dl>
            <h3 className="mt">Clinical record</h3>
            <p><b>Symptoms:</b> {openVisit.consultation?.symptoms.join(', ') || 'Not recorded'}</p>
            <p><b>Diagnosis:</b> {openVisit.consultation?.diagnosis.join(', ') || 'Not recorded'}</p>
            <p><b>Clinical history:</b> {openVisit.consultation?.clinicalHistory || 'Not recorded'}</p>
            <p><b>Examination:</b> {openVisit.consultation?.examinationNotes || 'Not recorded'}</p>
            <p><b>Treatment plan:</b> {openVisit.consultation?.treatmentPlan || 'Not recorded'}</p>
            <p><b>Vitals:</b> {openVisit.consultation?.vitals ? Object.entries(openVisit.consultation.vitals).filter(([,v])=>v).map(([k,v])=>`${k}: ${v}`).join(' · ') || 'Not recorded' : 'Not recorded'}</p>
            <p><b>Follow-up:</b> {[openVisit.consultation?.followUpDate,openVisit.consultation?.followUpInstructions].filter(Boolean).join(' · ') || 'Not recorded'}</p>
            <h3 className="mt">Previous prescription</h3>
            {openVisit.prescription?.items.length ? <ul className="history-rx">{openVisit.prescription.items.map((m,i)=><li key={i}><b>{m.name}</b> — {[m.dose,m.dosageForm,m.route,m.frequency,m.days?`${m.days} days`:'',m.quantity,m.instructions].filter(Boolean).join(' · ')}</li>)}</ul> : <p className="muted">No prescription recorded for this visit.</p>}
            {openVisit.prescription?.advice && <p>{openVisit.prescription.advice}</p>}
            <h3 className="mt">Additional notes</h3>
            <p className="record-notes">{openVisit.notes.trim() ? openVisit.notes : 'No notes were written.'}</p>
          </>
        )}
      </Drawer>
    </div>
  );
}
