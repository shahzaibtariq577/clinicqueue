import { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface Props {
  label: string;
  value: ReactNode;
  hint?: string;
  to?: string; // makes the whole card a link
  tone?: 'default' | 'success' | 'warning' | 'danger';
}

/** One headline number. Pass real values from the server; show "–" while unknown. */
export default function StatCard({ label, value, hint, to, tone = 'default' }: Props) {
  const body = (
    <>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </>
  );
  return to ? (
    <Link className={`stat-card ${tone} linked`} to={to}>{body}</Link>
  ) : (
    <div className={`stat-card ${tone}`}>{body}</div>
  );
}
