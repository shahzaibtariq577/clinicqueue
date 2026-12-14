import { useCallback, useEffect, useRef, useState } from 'react';
import { api, downloadFile } from '../api';
import { useAuth } from '../AuthContext';
import { formatDay } from '../format';
import DayVisits from '../components/DayVisits';
import PatientsChart from '../components/PatientsChart';
import { StatusFilter } from '../dayView';
import '../reports.css';
import { FormField, PageHeader } from '../ui';

interface DayStats {
  totalTokens: number;
  seen: number;
  noShow: number;
  cancelled: number;
  stillOpen: number;
  avgWaitMinutes: number | null;
  avgConsultMinutes: number | null;
}


interface ManagementReport {
  patientGrowth: { month: string; newPatients: number }[];
  patientType: { newPatients: number; returningPatients: number };
  doctorVolume: { doctorId: string; name: string; patients: number }[];
  peakHours: { hour: string; patients: number }[];
  appointmentAttendanceRate: number | null;
  financialTrend: { month: string; collections: number; refunds: number; expenses: number; net: number }[];
}

interface DailyReport {
  date: string;
  from: string; // first day of the range, "YYYY-MM-DD" (clinic time)
  to: string; // last day, both ends included
  days: number;
  total: DayStats;
  doctors: (DayStats & { doctorId: string; name: string })[];
}

// Today's date in Pakistan time, like "2026-12-09" (the same day the server uses for tokens).
const todayInPakistan = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });

const minutes = (m: number | null) => (m === null ? '-' : `${m} min`);

/** Plain-words label for the report period: "Wed, 09 Dec 2026" or "Tue, 01 Dec 2026 to Wed, 09 Dec 2026". */
const periodLabel = (from: string, to: string) => (from === to ? formatDay(from) : `${formatDay(from)} to ${formatDay(to)}`);

/**
 * One page for all three roles. The server decides what each role may see; this page only hides what they cannot use:
 *  - admin: chart, any date range, every doctor, patient list
 *  - receptionist: today only (no date pickers, no chart, no patient list)
 *  - doctor: any date range, own numbers only
 */
export default function Reports() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const isReception = user?.role === 'receptionist';
  const isDoctor = user?.role === 'doctor';

  const [adminTab, setAdminTab] = useState<'daily' | 'management' | 'financial'>('daily');
  const [from, setFrom] = useState(todayInPakistan());
  const [to, setTo] = useState(todayInPakistan());
  const [report, setReport] = useState<DailyReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // Phase 5c: which doctor / status the patient list below shows
  const [doctorId, setDoctorId] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [reloadKey, setReloadKey] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const requestId = useRef(0); // ignores a slow answer if the dates changed meanwhile

  // The dates must make sense before anything is asked from the server.
  const missingDate = !from || !to;
  const orderError = !missingDate && from > to ? 'From date must be on or before the To date.' : '';
  const rangeError = missingDate ? 'Pick both dates.' : orderError;

  const load = useCallback(async () => {
    if (rangeError) {
      requestId.current++;
      setReport(null);
      setError('');
      setLoading(false);
      return;
    }
    const mine = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const data = await api<{ report: DailyReport }>(`/reports/daily?from=${from}&to=${to}`);
      if (mine === requestId.current) setReport(data.report);
    } catch (err) {
      if (mine !== requestId.current) return;
      setReport(null);
      setError(err instanceof Error ? err.message : 'Could not load the report');
    } finally {
      if (mine === requestId.current) setLoading(false);
    }
  }, [from, to, rangeError]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    setManagementLoading(true);
    api<{ report: ManagementReport }>('/reports/management')
      .then((data) => { if (active) { setManagement(data.report); setManagementError(''); } })
      .catch((err) => { if (active) setManagementError(err instanceof Error ? err.message : 'Could not load management report'); })
      .finally(() => { if (active) setManagementLoading(false); });
    return () => { active = false; };
  }, [isAdmin]);

  // A new period starts with a clean filter.
  useEffect(() => {
    setDoctorId('');
    setStatus('all');
  }, [from, to]);

  const today = () => {
    setFrom(todayInPakistan());
    setTo(todayInPakistan());
  };

  const [downloading, setDownloading] = useState(false);
  const [management, setManagement] = useState<ManagementReport | null>(null);
  const [managementError, setManagementError] = useState('');
  const [managementLoading, setManagementLoading] = useState(false);
  const downloadCsv = async () => {
    setDownloading(true);
    setError('');
    try {
      // The receptionist always gets today, so no dates are sent for them (the server decides "today").
      const query = isReception ? '' : `?from=${from}&to=${to}`;
      await downloadFile(`/reports/daily/csv${query}`, `clinicqueue-report-${from}-to-${to}.csv`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download the file');
    } finally {
      setDownloading(false);
    }
  };

  const refresh = () => {
    load();
    setReloadKey((k) => k + 1);
  };

  // Clicking a doctor in the totals shows the patients that doctor saw.
  const showDoctor = (id: string) => {
    setDoctorId(id);
    setStatus(id ? 'seen' : 'all');
    listRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const t = report?.total;

  return (
    <div className="page">
      <div className="no-print">
        <PageHeader
          title={isReception ? "Today's report" : isDoctor ? 'My report' : 'Reports'}
          subtitle={
            isReception
              ? "Today's tokens, patients seen, no-shows and average times."
              : isDoctor
                ? 'Your own patients seen, no-shows, cancelled tokens and average times for a day or a date range.'
                : 'Patients seen, no-shows, cancelled tokens and average times for a day or a date range.'
          }
        />
      </div>

      {isAdmin && <div className="workspace-tabs no-print" role="tablist" aria-label="Report sections">
        <button type="button" role="tab" aria-selected={adminTab === 'daily'} className={`workspace-tab ${adminTab === 'daily' ? 'active' : ''}`} onClick={() => setAdminTab('daily')}>Daily Activity</button>
        <button type="button" role="tab" aria-selected={adminTab === 'management'} className={`workspace-tab ${adminTab === 'management' ? 'active' : ''}`} onClick={() => setAdminTab('management')}>Management Overview</button>
        <button type="button" role="tab" aria-selected={adminTab === 'financial'} className={`workspace-tab ${adminTab === 'financial' ? 'active' : ''}`} onClick={() => setAdminTab('financial')}>Financial Reports</button>
      </div>}

      {isAdmin && adminTab === 'daily' && <div className="no-print"><PatientsChart /></div>}

      {isAdmin && adminTab === 'management' && (
        <div className="no-print">
          <section className="card management-report mt">
            <div className="row-actions" style={{ justifyContent: 'space-between' }}>
              <div><h2>Management overview</h2><p className="muted">Last 12 months · clinic-wide summary</p></div>
              <button type="button" className="small secondary" onClick={() => downloadFile('/reports/management/csv', 'clinicqueue-management-report.csv').catch((e) => setManagementError(e instanceof Error ? e.message : 'Could not export report'))}>Export management CSV</button>
            </div>
            {managementLoading && <p className="muted">Loading management metrics…</p>}
            {managementError && <div className="error" role="alert">{managementError}</div>}
            {management && <>
              <div className="report-cards">
                <div className="stat"><b>{management.patientType.newPatients}</b><span>New patients (first visit in period)</span></div>
                <div className="stat"><b>{management.patientType.returningPatients}</b><span>Returning patients</span></div>
                <div className="stat"><b>{management.appointmentAttendanceRate === null ? '—' : `${management.appointmentAttendanceRate}%`}</b><span>Appointment attendance</span></div>
              </div>
              <h3>Monthly patient growth</h3>
              <div className="report-table-wrap"><table><thead><tr><th>Month</th><th>New patient records</th></tr></thead><tbody>{management.patientGrowth.map((m) => <tr key={m.month}><td>{m.month}</td><td>{m.newPatients}</td></tr>)}</tbody></table></div>
              <div className="form-grid mt">
                <div><h3>Doctor-wise volume</h3><div className="report-table-wrap"><table><thead><tr><th>Doctor</th><th>Visits</th></tr></thead><tbody>{management.doctorVolume.map((d) => <tr key={d.doctorId}><td>{d.name}</td><td>{d.patients}</td></tr>)}</tbody></table></div></div>
                <div><h3>Peak clinic hours</h3><div className="report-table-wrap"><table><thead><tr><th>Hour</th><th>Visits</th></tr></thead><tbody>{management.peakHours.map((h) => <tr key={h.hour}><td>{h.hour}</td><td>{h.patients}</td></tr>)}</tbody></table></div></div>
              </div>
              <p className="muted report-note">Attendance is converted appointments divided by all appointments in the last 12 months. New/returning classification is based on whether a patient had a visit before this 12-month window.</p>
            </>}
          </section>
        </div>
      )}

      {isAdmin && adminTab === 'financial' && <section className="card mt no-print">
        <div className="row-actions" style={{ justifyContent: 'space-between' }}>
          <div><h2>Financial reports</h2><p className="muted">Last 12 months · clinic-wide financial trend</p></div>
          <button type="button" className="small secondary" onClick={() => downloadFile('/reports/management/csv', 'clinicqueue-management-report.csv').catch((e) => setManagementError(e instanceof Error ? e.message : 'Could not export report'))}>Export financial CSV</button>
        </div>
        {managementLoading && <p className="muted">Loading financial metrics…</p>}
        {managementError && <div className="error" role="alert">{managementError}</div>}
        {management && <><div className="report-table-wrap"><table><thead><tr><th>Month</th><th>Collections</th><th>Refunds</th><th>Expenses</th><th>Net</th></tr></thead><tbody>{management.financialTrend.map((m) => <tr key={m.month}><td>{m.month}</td><td>{m.collections.toLocaleString()}</td><td>{m.refunds.toLocaleString()}</td><td>{m.expenses.toLocaleString()}</td><td><b>{m.net.toLocaleString()}</b></td></tr>)}</tbody></table></div><p className="muted report-note">Net is collections minus refunds and expenses for each month.</p></>}
      </section>}

      {(!isAdmin || adminTab === 'daily') && (isReception ? (
        <div className="range-bar no-print">
          <div className="range-actions">
            <button type="button" className="small secondary" onClick={refresh}>Refresh</button>
            <button type="button" className="small secondary" onClick={downloadCsv} disabled={downloading}>
              {downloading ? 'Preparing...' : 'Download CSV'}
            </button>
          </div>
        </div>
      ) : (
        <div className="range-bar no-print">
          <FormField label="From date" htmlFor="report-from" error={orderError || undefined}>
            <input type="date" value={from} max={todayInPakistan()} onChange={(e) => setFrom(e.target.value)} />
          </FormField>
          <FormField label="To date" htmlFor="report-to">
            <input type="date" value={to} max={todayInPakistan()} onChange={(e) => setTo(e.target.value)} />
          </FormField>
          <div className="range-actions">
            <button type="button" className="small secondary" onClick={today}>Today</button>
            <button type="button" className="small secondary" onClick={refresh} disabled={Boolean(rangeError)}>Refresh</button>
            <button type="button" className="small secondary" onClick={downloadCsv} disabled={Boolean(rangeError) || downloading}>
              {downloading ? 'Preparing...' : 'Download CSV'}
            </button>
          </div>
        </div>
      ))}
      {(!isAdmin || adminTab === 'daily') && missingDate && <div className="error no-print" role="alert">{rangeError}</div>}

      {/* Only visible on paper */}
      {(!isAdmin || adminTab === 'daily') && report && <p className="print-only">Report for {periodLabel(report.from, report.to)}</p>}

      {(!isAdmin || adminTab === 'daily') && error && <div className="error">{error}</div>}
      {(!isAdmin || adminTab === 'daily') && loading && !report && <p className="muted">Loading...</p>}

      {(!isAdmin || adminTab === 'daily') && report && t && (
        <>
          {t.totalTokens === 0 ? (
            <p className="muted">No tokens were made {report.from === report.to ? `on ${formatDay(report.from)}` : `from ${formatDay(report.from)} to ${formatDay(report.to)}`}.</p>
          ) : (
            <>
              <div className="report-cards no-print">
                <div className="stat"><b>{t.seen}</b><span>Patients seen</span></div>
                <div className="stat"><b>{t.noShow}</b><span>No-shows</span></div>
                <div className="stat"><b>{t.cancelled}</b><span>Cancelled</span></div>
                <div className="stat"><b>{minutes(t.avgWaitMinutes)}</b><span>Average wait</span></div>
                <div className="stat"><b>{minutes(t.avgConsultMinutes)}</b><span>Average consultation</span></div>
              </div>

              <div className="card report-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Doctor</th>
                      <th>Tokens</th>
                      <th>Seen</th>
                      <th>No-show</th>
                      <th>Cancelled</th>
                      <th>Still open</th>
                      <th>Avg wait</th>
                      <th>Avg consultation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.doctors.map((d) => (
                      <tr key={d.doctorId} className={doctorId === d.doctorId ? 'report-row-active' : ''}>
                        <td>
                          {isAdmin ? (
                            <button type="button" className="link-btn" onClick={() => showDoctor(d.doctorId)}>
                              {d.name}
                            </button>
                          ) : (
                            d.name
                          )}
                        </td>
                        <td>{d.totalTokens}</td>
                        <td>{d.seen}</td>
                        <td>{d.noShow}</td>
                        <td>{d.cancelled}</td>
                        <td>{d.stillOpen}</td>
                        <td>{minutes(d.avgWaitMinutes)}</td>
                        <td>{minutes(d.avgConsultMinutes)}</td>
                      </tr>
                    ))}
                    {!isDoctor && (
                      <tr className={`report-total ${isAdmin && doctorId === '' && status === 'all' ? 'report-row-active' : ''}`}>
                        <td>
                          {isAdmin ? (
                            <button type="button" className="link-btn" onClick={() => showDoctor('')}>
                              All doctors
                            </button>
                          ) : (
                            'All doctors'
                          )}
                        </td>
                        <td>{t.totalTokens}</td>
                        <td>{t.seen}</td>
                        <td>{t.noShow}</td>
                        <td>{t.cancelled}</td>
                        <td>{t.stillOpen}</td>
                        <td>{minutes(t.avgWaitMinutes)}</td>
                        <td>{minutes(t.avgConsultMinutes)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {report.days > 1 && <p className="muted range-note no-print">Showing {report.days} days combined.</p>}
              <p className="muted report-note">
                Average wait = from token creation until the doctor calls the patient.
                {isAdmin && " Click a doctor's name to see the patients they saw."}
              </p>

              {isAdmin && (
                <div ref={listRef}>
                  <DayVisits
                    from={report.from}
                    to={report.to}
                    doctors={report.doctors}
                    doctorId={doctorId}
                    status={status}
                    reloadKey={reloadKey}
                    onDoctorChange={setDoctorId}
                    onStatusChange={setStatus}
                  />
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
