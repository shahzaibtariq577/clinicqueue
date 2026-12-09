import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import DayVisits from '../components/DayVisits';
import { StatusFilter } from '../dayView';
import '../reports.css';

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
  total: DayStats;
  doctors: (DayStats & { doctorId: string; name: string })[];
}

// Today's date in Pakistan time, like "2026-12-09" (the same day the server uses for tokens).
const todayInPakistan = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });

const minutes = (m: number | null) => (m === null ? '-' : `${m} min`);

export default function Reports() {
  const [date, setDate] = useState(todayInPakistan());
  const [report, setReport] = useState<DailyReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // Phase 5c: which doctor / status the patient list below shows
  const [doctorId, setDoctorId] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [reloadKey, setReloadKey] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api<{ report: DailyReport }>(`/reports/daily?date=${date}`);
      setReport(data.report);
    } catch (err) {
      setReport(null);
      setError(err instanceof Error ? err.message : 'Could not load the report');
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  // A new day starts with a clean filter.
  useEffect(() => {
    setDoctorId('');
    setStatus('all');
  }, [date]);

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
      <Link className="back-link" to="/">← Back to dashboard</Link>
      <h1 className="no-print">Daily report</h1>
      <p className="muted no-print">Patients seen, no-shows, cancelled tokens and average times for one day.</p>

      <div className="report-date no-print">
        <label htmlFor="report-date">Date</label>
        <input
          id="report-date"
          type="date"
          value={date}
          max={todayInPakistan()}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
        <button type="button" className="small secondary" onClick={() => setDate(todayInPakistan())}>Today</button>
        <button type="button" className="small secondary" onClick={refresh}>Refresh</button>
      </div>

      {error && <div className="error">{error}</div>}
      {loading && !report && <p className="muted">Loading...</p>}

      {report && t && (
        <>
          {t.totalTokens === 0 ? (
            <p className="muted">No tokens were made on {report.date}.</p>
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
                          <button type="button" className="link-btn" onClick={() => showDoctor(d.doctorId)}>
                            {d.name}
                          </button>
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
                    <tr className={`report-total ${doctorId === '' && status === 'all' ? 'report-row-active' : ''}`}>
                      <td>
                        <button type="button" className="link-btn" onClick={() => showDoctor('')}>
                          All doctors
                        </button>
                      </td>
                      <td>{t.totalTokens}</td>
                      <td>{t.seen}</td>
                      <td>{t.noShow}</td>
                      <td>{t.cancelled}</td>
                      <td>{t.stillOpen}</td>
                      <td>{minutes(t.avgWaitMinutes)}</td>
                      <td>{minutes(t.avgConsultMinutes)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="muted report-note">
                Average wait = from token creation until the doctor calls the patient. Click a doctor's name to see the
                patients they saw.
              </p>

              <div ref={listRef}>
                <DayVisits
                  date={report.date}
                  doctors={report.doctors}
                  doctorId={doctorId}
                  status={status}
                  reloadKey={reloadKey}
                  onDoctorChange={setDoctorId}
                  onStatusChange={setStatus}
                />
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
