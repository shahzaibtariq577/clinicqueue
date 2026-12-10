import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import '../charts.css';
import { ErrorBanner, LoadingSkeleton } from '../ui';

interface TrendPoint {
  date: string; // "YYYY-MM-DD"
  tokens: number;
  seen: number;
}

interface Trend {
  from: string;
  to: string;
  days: number;
  points: TrendPoint[];
  totalTokens: number;
  totalSeen: number;
}

type Days = 7 | 30;

const W = 640;
const H = 240;
const PAD = { top: 12, right: 12, bottom: 34, left: 34 };

/** Top of the y axis: a round number above the biggest bar, with 4 steps. */
function niceMax(max: number): { top: number; step: number } {
  const step = Math.max(1, Math.ceil(max / 4));
  const mag = 10 ** Math.floor(Math.log10(step));
  const nice = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= step) ?? step;
  return { top: nice * 4, step: nice };
}

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const parts = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  return { weekday: WEEKDAY[d.getUTCDay()], day: d.getUTCDate() };
};
const longLabel = (date: string) => {
  const p = parts(date);
  return `${p.weekday} ${date.slice(8, 10)}/${date.slice(5, 7)}`;
};

/** Bar chart of patients seen per day for the last 7 or 30 days. Drawn with plain SVG (no chart library). */
export default function PatientsChart() {
  const [days, setDays] = useState<Days>(7);
  const [data, setData] = useState<Trend | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0); // ignores a slow answer if the person switched 7/30 meanwhile

  const load = useCallback(async () => {
    const mine = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const res = await api<{ trend: Trend }>(`/reports/trend?days=${days}`);
      if (mine === requestId.current) setData(res.trend);
    } catch (err) {
      if (mine !== requestId.current) return;
      setData(null);
      setError(err instanceof Error ? err.message : 'Could not load the chart');
    } finally {
      if (mine === requestId.current) setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  return (
    <section className="card trend-card" aria-label="Patients per day">
      <div className="trend-head">
        <h2>Patients per day</h2>
        <div className="trend-toggle" role="group" aria-label="Period">
          {([7, 30] as const).map((d) => (
            <button key={d} type="button" className="small secondary" aria-pressed={days === d} onClick={() => setDays(d)}>
              Last {d} days
            </button>
          ))}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !data && !error && <LoadingSkeleton lines={4} />}

      {data && (
        <>
          <p className="muted trend-summary">
            {data.totalSeen === 0
              ? `No patients were seen in the last ${data.days} days.`
              : `${data.totalSeen} patient${data.totalSeen === 1 ? '' : 's'} seen in the last ${data.days} days (${data.totalTokens} token${data.totalTokens === 1 ? '' : 's'} made).`}
          </p>
          {(() => {
            const max = Math.max(0, ...data.points.map((p) => p.seen));
            const { top, step } = niceMax(max);
            const slot = plotW / data.points.length;
            const barW = Math.max(3, slot * 0.64);
            const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
            const labelEvery = data.days === 7 ? 1 : 5;
            return (
              <div className="trend-scroll">
              <svg
                className="trend-chart"
                viewBox={`0 0 ${W} ${H}`}
                role="img"
                aria-label={`Bar chart: patients seen per day, last ${data.days} days, ${data.totalSeen} in total`}
              >
                {[0, 1, 2, 3, 4].map((i) => (
                  <g key={i}>
                    <line className="grid-line" x1={PAD.left} x2={W - PAD.right} y1={y(i * step)} y2={y(i * step)} />
                    <text className="axis-text" x={PAD.left - 6} y={y(i * step) + 4} textAnchor="end">{i * step}</text>
                  </g>
                ))}
                {data.points.map((p, i) => {
                  const x = PAD.left + slot * i + (slot - barW) / 2;
                  const h = (p.seen / top) * plotH;
                  const showLabel = (data.days - 1 - i) % labelEvery === 0;
                  const pt = parts(p.date);
                  return (
                    <g key={p.date}>
                      <rect className={`bar ${p.seen === 0 ? 'zero' : ''}`} x={x} y={p.seen === 0 ? y(0) - 2 : y(p.seen)} width={barW} height={p.seen === 0 ? 2 : h} rx={2}>
                        <title>{`${longLabel(p.date)}: ${p.seen} seen, ${p.tokens} token${p.tokens === 1 ? '' : 's'}`}</title>
                      </rect>
                      {showLabel && (
                        <text className="axis-text" x={x + barW / 2} y={H - 16} textAnchor="middle">
                          {data.days === 7 ? pt.weekday : pt.day}
                        </text>
                      )}
                      {showLabel && data.days === 7 && (
                        <text className="axis-text" x={x + barW / 2} y={H - 4} textAnchor="middle">{pt.day}</text>
                      )}
                    </g>
                  );
                })}
              </svg>
              </div>
            );
          })()}
          {/* The same numbers as text, for screen readers. */}
          <table className="sr-only">
            <caption>Patients seen per day</caption>
            <thead><tr><th>Day</th><th>Seen</th><th>Tokens</th></tr></thead>
            <tbody>
              {data.points.map((p) => (
                <tr key={p.date}><td>{p.date}</td><td>{p.seen}</td><td>{p.tokens}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
