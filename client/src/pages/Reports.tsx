import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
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

  const t = report?.total;

  return (
    <div className="page">
      <Link className="back-link" to="/">← Back to dashboard</Link>
      <h1>Daily report</h1>
      <p className="muted">Patients seen, no-shows, cancelled tokens and average times for one day.</p>

      <div className="report-date">
        <label htmlFor="report-date">Date</label>
        <input
          id="report-date"
          type="date"
          value={date}
          max={todayInPakistan()}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
        <button type="button" className="small secondary" onClick={() => setDate(todayInPakistan())}>Today</button>
        <button type="button" className="small secondary" onClick={load}>Refresh</button>
      </div>

      {error && <div className="error">{error}</div>}
      {loading && !report && <p className="muted">Loading...</p>}

      {report && t && (
        <>
          {t.totalTokens === 0 ? (
            <p className="muted">No tokens were made on {report.date}.</p>
          ) : (
            <>
              <div className="report-cards">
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
                      <tr key={d.doctorId}>
                        <td>{d.name}</td>
                        <td>{d.totalTokens}</td>
                        <td>{d.seen}</td>
                        <td>{d.noShow}</td>
                        <td>{d.cancelled}</td>
                        <td>{d.stillOpen}</td>
                        <td>{minutes(d.avgWaitMinutes)}</td>
                        <td>{minutes(d.avgConsultMinutes)}</td>
                      </tr>
                    ))}
                    <tr className="report-total">
                      <td>All doctors</td>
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
              <p className="muted">Average wait = from token creation until the doctor calls the patient.</p>
            </>
          )}
        </>
      )}
    </div>
  );
}
