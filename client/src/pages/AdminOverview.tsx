import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth, User } from '../AuthContext';
import { formatClock, formatPhone, formatWait, waitMinutes } from '../format';
import { useNow, useTodayVisits } from '../hooks/useTodayVisits';
import { Visit } from '../types';
import { Column, DataTable, PageHeader, StatCard, StatusBadge } from '../ui';

const PREVIEW_ROWS = 8;
const OPEN: Visit['status'][] = ['waiting', 'called', 'in_consultation'];

interface TodayReport {
  total: { avgWaitMinutes: number | null; avgConsultMinutes: number | null };
}

interface DoctorRow {
  id: string;
  name: string;
  speciality: string | null;
  waiting: number;
  inProgress: number;
  done: number;
  total: number;
}

/** Admin home: today's real numbers, who is busy, and a snapshot of the open queue. No made-up data. */
export default function AdminOverview() {
  const { user } = useAuth();
  const { visits, loading, error, live, lastLoaded, reload } = useTodayVisits();
  const now = useNow();

  // Staff (for the active-staff count and for doctors with no tokens yet) and today's averages.
  const [staff, setStaff] = useState<User[] | null>(null);
  const [staffError, setStaffError] = useState(false);
  const [report, setReport] = useState<TodayReport | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<{ users: User[] }>('/users')
      .then((d) => !cancelled && setStaff(d.users))
      .catch(() => !cancelled && setStaffError(true));
    return () => {
      cancelled = true;
    };
  }, []);

  // Averages come from the same report the Reports page uses, refreshed whenever the queue reloads.
  const loadReport = useCallback(async () => {
    try {
      const d = await api<{ report: TodayReport }>('/reports/daily');
      setReport(d.report);
    } catch {
      setReport(null);
    }
  }, []);
  useEffect(() => {
    loadReport();
  }, [loadReport, lastLoaded]);

  const count = (s: Visit['status']) => visits.filter((v) => v.status === s).length;
  const known = !loading && !error;
  const show = (n: number) => (known ? n : '–');
  const withDoctor = count('called') + count('in_consultation');
  const closedOut = count('no_show') + count('cancelled');

  const activeStaff = staff?.filter((u) => u.isActive) ?? [];
  const activeDoctors = activeStaff.filter((u) => u.role === 'doctor').length;
  const activeReceptionists = activeStaff.filter((u) => u.role === 'receptionist').length;

  // One row per active doctor (even with no tokens yet), plus any doctor who has tokens today.
  const doctorRows = useMemo<DoctorRow[]>(() => {
    const rows = new Map<string, DoctorRow>();
    for (const u of staff ?? []) {
      if (u.role === 'doctor' && u.isActive) {
        rows.set(u.id, { id: u.id, name: u.name, speciality: u.speciality, waiting: 0, inProgress: 0, done: 0, total: 0 });
      }
    }
    for (const v of visits) {
      if (!v.doctor) continue;
      const row = rows.get(v.doctor.id) ?? { id: v.doctor.id, name: v.doctor.name, speciality: null, waiting: 0, inProgress: 0, done: 0, total: 0 };
      row.total += 1;
      if (v.status === 'waiting') row.waiting += 1;
      else if (v.status === 'called' || v.status === 'in_consultation') row.inProgress += 1;
      else if (v.status === 'done') row.done += 1;
      rows.set(v.doctor.id, row);
    }
    return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [staff, visits]);

  // Open tokens only (waiting, called, in consultation), oldest token first.
  const openVisits = useMemo(
    () => visits.filter((v) => OPEN.includes(v.status)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [visits]
  );

  const queueColumns: Column<Visit>[] = [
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

  const doctorColumns: Column<DoctorRow>[] = [
    {
      key: 'doctor',
      header: 'Doctor',
      render: (d) => (
        <>
          <b>{d.name}</b>
          {d.speciality && <div className="muted">{d.speciality}</div>}
        </>
      ),
    },
    { key: 'waiting', header: 'Waiting', render: (d) => d.waiting },
    { key: 'progress', header: 'Called / in consultation', render: (d) => d.inProgress },
    { key: 'done', header: 'Done', render: (d) => d.done },
    { key: 'total', header: 'Tokens today', render: (d) => d.total },
  ];

  const avgWait = report?.total.avgWaitMinutes ?? null;
  const avgConsult = report?.total.avgConsultMinutes ?? null;
  const fmtMin = (m: number | null) => (m === null ? '–' : `${m} min`);

  return (
    <div className="page">
      <PageHeader
        title="Clinic overview"
        subtitle={`Welcome, ${user?.name ?? ''}. Here is what is happening today.`}
        actions={
          <>
            <Link className="btn" to="/queue">Create token</Link>
            <Link className="btn secondary" to="/reports">Reports</Link>
            <Link className="btn secondary" to="/staff">Staff & Access</Link>
          </>
        }
      />

      <div className="stat-grid">
        <StatCard label="Tokens today" value={show(visits.length)} to="/queue" />
        <StatCard label="Waiting" value={show(count('waiting'))} tone="warning" />
        <StatCard
          label="With a doctor"
          value={show(withDoctor)}
          hint={known && count('in_consultation') > 0 ? `${count('in_consultation')} in consultation` : undefined}
        />
        <StatCard
          label="Done"
          value={show(count('done'))}
          tone="success"
          hint={known && closedOut > 0 ? `${count('no_show')} no-show · ${count('cancelled')} cancelled` : undefined}
        />
        <StatCard label="Average wait" value={known ? fmtMin(avgWait) : '–'} hint={known && avgConsult !== null ? `Consultation ${fmtMin(avgConsult)}` : 'Today, until called'} />
        <StatCard
          label="Active staff"
          value={staff ? activeStaff.length : staffError ? '–' : '…'}
          hint={staff ? `${activeDoctors} doctor${activeDoctors === 1 ? '' : 's'} · ${activeReceptionists} receptionist${activeReceptionists === 1 ? '' : 's'}` : undefined}
          to="/staff"
        />
      </div>

      <div className="card">
        <div className="toolbar">
          <div>
            <h2>Queue snapshot</h2>
            <span className="muted">
              {live ? 'Live' : `Not live · last refreshed ${lastLoaded ? formatClock(lastLoaded.toISOString()) : '-'}`}
            </span>
          </div>
          <div className="row-actions">
            <button type="button" className="small secondary" onClick={() => { reload(); loadReport(); }}>Refresh</button>
            <Link className="btn small secondary" to="/queue">Open queue</Link>
          </div>
        </div>
        <div className="mt">
          <DataTable
            columns={queueColumns}
            rows={openVisits.slice(0, PREVIEW_ROWS)}
            rowKey={(v) => v.id}
            loading={loading}
            error={error}
            onRetry={reload}
            caption="Open tokens in today's queue"
            empty={{
              title: visits.length === 0 ? 'No tokens yet today' : 'Nobody is waiting',
              text: visits.length === 0 ? 'Tokens appear here as soon as the front desk creates them.' : 'Every token today is finished, cancelled or marked no-show.',
            }}
          />
          {openVisits.length > PREVIEW_ROWS && (
            <p className="muted mt-sm">Showing {PREVIEW_ROWS} of {openVisits.length} open tokens. <Link to="/queue">See all</Link></p>
          )}
        </div>
      </div>

      <div className="card mt">
        <h2>Doctors today</h2>
        <div className="mt">
          <DataTable
            columns={doctorColumns}
            rows={doctorRows}
            rowKey={(d) => d.id}
            loading={(loading || staff === null) && !staffError}
            error={staffError && doctorRows.length === 0 ? 'Could not load the doctors' : ''}
            caption="Tokens per doctor today"
            empty={{
              title: 'No doctors yet',
              text: 'Add a doctor so tokens can be created.',
              action: <Link className="btn small" to="/staff?new=1">Add staff</Link>,
            }}
          />
        </div>
      </div>
    </div>
  );
}
