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

      {isAdmin && (
        <div className="no-print">
          <PatientsChart />
        </div>
      )}

      {isReception ? (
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
      )}
      {missingDate && <div className="error no-print" role="alert">{rangeError}</div>}

      {/* Only visible on paper */}
      {report && <p className="print-only">Report for {periodLabel(report.from, report.to)}</p>}

      {error && <div className="error">{error}</div>}
      {loading && !report && <p className="muted">Loading...</p>}

      {report && t && (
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
