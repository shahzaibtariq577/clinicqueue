import { Link } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { formatClock, formatWait, waitMinutes } from '../format';
import { useNow, useTodayVisits } from '../hooks/useTodayVisits';
import { PageHeader, PatientSummaryCard, StatCard } from '../ui';
import '../doctor.css';

/** Doctor home: this doctor's own numbers for today, the next patient, and two different places to go. */
export default function DoctorDashboard() {
  const { user } = useAuth();
  const { visits, loading, error, live, lastLoaded, reload } = useTodayVisits();
  const now = useNow();

  const count = (s: string) => visits.filter((v) => v.status === s).length;
  const known = !loading && !error;
  const show = (n: number) => (known ? n : '–');
  // The same patient that "Call next" would call: the lowest waiting token.
  const next = visits.filter((v) => v.status === 'waiting').sort((a, b) => a.tokenNumber - b.tokenNumber)[0] ?? null;

  return (
    <div className="page">
      <PageHeader
        title={`Welcome, ${user?.name ?? ''}`}
        subtitle={`${user?.speciality ? `${user.speciality} · ` : ''}Your numbers for today.`}
        actions={
          <>
            <Link className="btn" to="/doctor">Open live queue</Link>
            <Link className="btn secondary" to="/doctor/history">Search patient history</Link>
          </>
        }
      />

      {error && (
        <div className="error banner" role="alert">
          <span>{error}</span>
          <button type="button" className="small secondary" onClick={() => reload()}>Try again</button>
        </div>
      )}

      <div className="stat-grid">
        <StatCard label="Waiting" value={show(count('waiting'))} tone="warning" to="/doctor" />
        <StatCard label="Called" value={show(count('called'))} to="/doctor" />
        <StatCard label="Done today" value={show(count('done'))} tone="success" />
      </div>

      <div className="card">
        <div className="toolbar">
          <h2>Next patient</h2>
          <span className="muted">{live ? 'Live' : `Not live · last refreshed ${lastLoaded ? formatClock(lastLoaded.toISOString()) : '-'}`}</span>
        </div>
        {loading ? (
          <p className="muted mt-sm">Loading...</p>
        ) : next ? (
          <div className="mt-sm">
            <PatientSummaryCard
              name={next.patient?.name ?? 'Unknown patient'}
              age={next.patient?.age}
              gender={next.patient?.gender}
              tokenNumber={next.tokenNumber}
              aside={<span className="muted">Waiting {formatWait(waitMinutes(next, now))}</span>}
            />
          </div>
        ) : (
          <p className="muted mt-sm">Nobody is waiting right now.</p>
        )}
      </div>

      <div className="action-grid mt">
        <div className="card">
          <h3>Live Queue</h3>
          <p className="muted">Call the next patient, run the consultation and write notes for today.</p>
          <Link className="btn mt-sm" to="/doctor">Open live queue</Link>
        </div>
        <div className="card">
          <h3>Patient History</h3>
          <p className="muted">Search any patient by name or phone and read their earlier visits and notes.</p>
          <Link className="btn secondary mt-sm" to="/doctor/history">Search patient history</Link>
        </div>
      </div>
    </div>
  );
}
