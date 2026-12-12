import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { Column, DataTable, PageHeader, Pagination } from '../ui';
import type { User } from '../AuthContext';
import '../activity.css';

interface Change {
  field: string;
  from?: string | number | boolean | null;
  to?: string | number | boolean | null;
}

interface LogRow {
  id: string;
  createdAt: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityLabel: string | null;
  changes: Change[];
}

interface LogPage {
  page: number;
  pageSize: number;
  total: number;
  logs: LogRow[];
}

// Plain-language names for every action the server can record.
const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'Logged in',
  'patient.create': 'Registered patient',
  'patient.update': 'Edited patient',
  'patient.export': 'Exported patient list',
  'patient.view': 'Opened patient profile',
  'patient.prescriptions_view': 'Viewed patient prescriptions',
  'user.create': 'Added staff account',
  'user.update': 'Edited staff account',
  'user.deactivate': 'Deactivated staff account',
  'clinic.settings_update': 'Changed clinic settings',
  'doctor.fee_update': 'Changed doctor fee',
  'payment.collect': 'Collected payment',
  'prescription.save': 'Saved prescription',
  'visit.create': 'Created token',
  'visit.status_change': 'Changed token status',
  'visit.notes_update': 'Edited consultation notes',
  'appointment.book': 'Booked appointment',
  'appointment.cancel': 'Cancelled appointment',
  'appointment.reschedule': 'Rescheduled appointment',
  'appointment.waitlist_add': 'Added to waiting list',
  'appointment.waitlist_remove': 'Removed from waiting list',
  'appointment.schedule': 'Changed doctor schedule',
  'appointment.check_in': 'Checked in appointment',
};

const ACTION_GROUPS: { label: string; actions: string[] }[] = [
  { label: 'Patients', actions: ['patient.create', 'patient.update', 'patient.export', 'patient.view', 'patient.prescriptions_view'] },
  { label: 'Tokens & queue', actions: ['visit.create', 'visit.status_change', 'visit.notes_update'] },
  { label: 'Appointments', actions: ['appointment.book', 'appointment.cancel', 'appointment.reschedule', 'appointment.check_in', 'appointment.waitlist_add', 'appointment.waitlist_remove', 'appointment.schedule'] },
  { label: 'Billing', actions: ['payment.collect', 'doctor.fee_update'] },
  { label: 'Prescriptions', actions: ['prescription.save'] },
  { label: 'Staff & settings', actions: ['user.create', 'user.update', 'user.deactivate', 'clinic.settings_update'] },
  { label: 'Sign-ins', actions: ['auth.login'] },
];

const FIELD_LABEL: Record<string, string> = {
  name: 'Name',
  age: 'Age',
  dateOfBirth: 'Date of birth',
  emergencyContact: 'Emergency contact',
  gender: 'Gender',
  phone: 'Phone',
  address: 'Address',
  speciality: 'Speciality',
  fee: 'Fee',
  doctorFee: 'Default fee',
  defaultConsultMinutes: 'Consultation minutes',
  workingHours: 'Working hours',
  isActive: 'Active',
  password: 'Password',
  status: 'Status',
  amount: 'Amount',
  discount: 'Discount',
  method: 'Payment method',
};

const ROLE_LABEL: Record<string, string> = { admin: 'Admin', receptionist: 'Receptionist', doctor: 'Doctor' };

const show = (v: Change['from']): string => (v === null || v === undefined || v === '' ? '—' : String(v));

const formatWhen = (iso: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Karachi',
  }).format(new Date(iso));

function Details({ changes }: { changes: Change[] }) {
  if (changes.length === 0) return <span className="muted">—</span>;
  return (
    <ul className="audit-changes">
      {changes.map((c) => (
        <li key={c.field}>
          <b>{FIELD_LABEL[c.field] ?? c.field}:</b>{' '}
          {c.from === null || c.from === undefined ? (
            <span>{show(c.to)}</span>
          ) : (
            <span>
              {show(c.from)} <span aria-label="changed to">→</span> {show(c.to)}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

const COLUMNS: Column<LogRow>[] = [
  { key: 'when', header: 'When', className: 'audit-when', render: (r) => formatWhen(r.createdAt) },
  {
    key: 'who',
    header: 'Staff member',
    render: (r) => (
      <>
        {r.actorName}
        <div className="muted audit-role">{ROLE_LABEL[r.actorRole] ?? r.actorRole}</div>
      </>
    ),
  },
  { key: 'action', header: 'Action', render: (r) => ACTION_LABEL[r.action] ?? r.action },
  { key: 'record', header: 'Record', render: (r) => r.entityLabel ?? '—' },
  { key: 'details', header: 'Details', render: (r) => <Details changes={r.changes} /> },
];

/** Admin only: a read-only history of who did what. Entries cannot be edited or deleted. */
export default function ActivityLog() {
  const [data, setData] = useState<LogPage | null>(null);
  const [staff, setStaff] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [actorId, setActorId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const rangeBad = from !== '' && to !== '' && from > to;
  const filtering = action !== '' || actorId !== '' || from !== '' || to !== '';

  // Staff list for the "Staff member" filter. If it fails the page still works without that filter.
  useEffect(() => {
    api<{ users: User[] }>('/users')
      .then((d) => setStaff(d.users))
      .catch(() => setStaff([]));
  }, []);

  const load = useCallback(async () => {
    if (rangeBad) return;
    setLoading(true);
    const q = new URLSearchParams({ page: String(page) });
    if (action) q.set('action', action);
    if (actorId) q.set('actorId', actorId);
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    try {
      setData(await api<LogPage>(`/audit-logs?${q.toString()}`));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the activity log');
    } finally {
      setLoading(false);
    }
  }, [page, action, actorId, from, to, rangeBad]);

  useEffect(() => {
    load();
  }, [load]);

  // A new filter always starts again from page 1.
  const change = (setter: (v: string) => void) => (v: string) => {
    setter(v);
    setPage(1);
  };

  const reset = () => {
    setAction('');
    setActorId('');
    setFrom('');
    setTo('');
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="Activity Log"
        subtitle="A permanent record of who changed what, and when. Entries cannot be edited or deleted. Passwords and medical notes are never recorded."
        actions={
          <button type="button" className="secondary" onClick={load} disabled={loading}>
            Refresh
          </button>
        }
      />

      <div className="card">
        <div className="filters audit-filters">
          <div>
            <label htmlFor="audit-action">Action</label>
            <select id="audit-action" value={action} onChange={(e) => change(setAction)(e.target.value)}>
              <option value="">All actions</option>
              {ACTION_GROUPS.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.actions.map((a) => (
                    <option key={a} value={a}>
                      {ACTION_LABEL[a]}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="audit-staff">Staff member</label>
            <select id="audit-staff" value={actorId} onChange={(e) => change(setActorId)(e.target.value)}>
              <option value="">Everyone</option>
              {staff.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({ROLE_LABEL[u.role] ?? u.role})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="audit-from">From</label>
            <input id="audit-from" type="date" value={from} max={to || undefined} onChange={(e) => change(setFrom)(e.target.value)} />
          </div>
          <div>
            <label htmlFor="audit-to">To</label>
            <input id="audit-to" type="date" value={to} min={from || undefined} onChange={(e) => change(setTo)(e.target.value)} />
          </div>
          {filtering && (
            <div className="audit-reset">
              <button type="button" className="small secondary" onClick={reset}>
                Clear filters
              </button>
            </div>
          )}
        </div>
        {rangeBad && (
          <p className="error" role="alert">
            The “From” date must be on or before the “To” date.
          </p>
        )}

        <div className="mt">
          <DataTable
            caption="Activity log"
            columns={COLUMNS}
            rows={rangeBad ? [] : data?.logs ?? []}
            rowKey={(r) => r.id}
            loading={loading}
            error={error}
            onRetry={load}
            empty={
              filtering
                ? { title: 'No activity matches these filters', action: <button type="button" className="small secondary" onClick={reset}>Clear filters</button> }
                : { title: 'No activity recorded yet', text: 'Actions like registering patients and collecting payments will appear here.' }
            }
          />
          {data && !rangeBad && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPageChange={setPage} />}
        </div>
      </div>
    </>
  );
}
