import { Link } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { formatClock, formatPhone, formatWait, waitMinutes } from '../format';
import { useNow, useTodayVisits } from '../hooks/useTodayVisits';
import { Column, DataTable, PageHeader, StatCard, StatusBadge } from '../ui';
import { Visit } from '../types';

const PREVIEW_ROWS = 8;

/** Front-desk home: real counts for today, three quick actions, and a preview of today's queue. */
export default function ReceptionDashboard() {
  const { user } = useAuth();
  const { visits, loading, error, live, lastLoaded, reload } = useTodayVisits();
  const now = useNow();

  const count = (s: Visit['status']) => visits.filter((v) => v.status === s).length;
  const known = !loading && !error;
  const show = (n: number) => (known ? n : '–');

  // Open tokens first (waiting, called, in consultation), then the rest, each by token number.
  const rank = (v: Visit) => (['waiting', 'called', 'in_consultation'].includes(v.status) ? 0 : 1);
  const preview = [...visits].sort((a, b) => rank(a) - rank(b) || a.tokenNumber - b.tokenNumber).slice(0, PREVIEW_ROWS);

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
    { key: 'created', header: 'Created', render: (v) => formatClock(v.createdAt) },
    { key: 'wait', header: 'Wait', render: (v) => formatWait(waitMinutes(v, now)) },
    { key: 'status', header: 'Status', render: (v) => <StatusBadge status={v.status} /> },
  ];

  return (
    <div className="page">
      <PageHeader
        title="Front desk"
        subtitle={`Welcome, ${user?.name ?? ''}. Here is what is happening today.`}
        actions={
          <>
            <Link className="btn" to="/patients?new=1">Add patient</Link>
            <Link className="btn" to="/queue">Create token</Link>
            <Link className="btn secondary" to="/queue">Open queue</Link>
          </>
        }
      />

      <div className="stat-grid">
        <StatCard label="Tokens today" value={show(visits.length)} to="/queue" />
        <StatCard label="Waiting" value={show(count('waiting'))} tone="warning" />
        <StatCard
          label="Called"
          value={show(count('called'))}
          hint={known && count('in_consultation') > 0 ? `${count('in_consultation')} in consultation` : undefined}
        />
        <StatCard label="Done" value={show(count('done'))} tone="success" />
      </div>

      <div className="card">
        <div className="toolbar">
          <div>
            <h2>Today's queue</h2>
            <span className="muted">
              {live ? 'Live' : `Not live · last refreshed ${lastLoaded ? formatClock(lastLoaded.toISOString()) : '-'}`}
            </span>
          </div>
          <div className="row-actions">
            <button type="button" className="small secondary" onClick={() => reload()}>Refresh</button>
            <Link className="btn small secondary" to="/queue">View full queue</Link>
          </div>
        </div>
        <div className="mt">
          <DataTable
            columns={columns}
            rows={preview}
            rowKey={(v) => v.id}
            loading={loading}
            error={error}
            onRetry={reload}
            caption="Today's queue preview"
            empty={{
              title: 'No tokens yet today',
              text: 'Create the first token when a patient arrives.',
              action: <Link className="btn small" to="/queue">Create token</Link>,
            }}
          />
          {visits.length > PREVIEW_ROWS && (
            <p className="muted mt-sm">Showing {PREVIEW_ROWS} of {visits.length} tokens. <Link to="/queue">See all</Link></p>
          )}
        </div>
      </div>
    </div>
  );
}
