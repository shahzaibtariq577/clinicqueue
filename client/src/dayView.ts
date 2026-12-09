import { Visit, VisitStatus } from './types';

// Helpers for the admin "who saw whom" list (Phase 5c). No React in here, so they are easy to test.

export type StatusFilter = 'all' | 'seen' | 'no_show' | 'cancelled' | 'open';

export const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'seen', label: 'Seen' },
  { value: 'no_show', label: 'No-show' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'open', label: 'Still open' },
];

/** Same meaning as the daily report: seen = done, still open = waiting + called + in consultation. */
export function matchesFilter(status: VisitStatus, filter: StatusFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'seen':
      return status === 'done';
    case 'no_show':
      return status === 'no_show';
    case 'cancelled':
      return status === 'cancelled';
    case 'open':
      return status === 'waiting' || status === 'called' || status === 'in_consultation';
  }
}

const minutesBetween = (from: string | null, to: string | null): number | null => {
  if (!from || !to) return null;
  const ms = new Date(to).getTime() - new Date(from).getTime();
  return Number.isNaN(ms) ? null : Math.max(0, ms / 60000);
};

/** Same as the report: token created until the doctor called the patient. */
export const waitMinutes = (v: Visit): number | null => minutesBetween(v.createdAt, v.calledAt);

/** Same as the report: started until finished, for finished (done) visits only. */
export const consultMinutes = (v: Visit): number | null =>
  v.status === 'done' ? minutesBetween(v.startedAt, v.completedAt) : null;

/** "-" (no data), "less than 1 min", "12 min", "1 h 5 min". */
export function formatDuration(m: number | null): string {
  if (m === null) return '-';
  if (m < 1) return '< 1 min';
  const whole = Math.round(m);
  if (whole < 60) return `${whole} min`;
  const h = Math.floor(whole / 60);
  const rest = whole % 60;
  return rest === 0 ? `${h} h` : `${h} h ${rest} min`;
}

/** A clock time in Pakistan time, like "09:05 AM". "-" when the step never happened. */
export function formatClock(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Karachi',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

/** Day (oldest first), then doctor name (A to Z), then token number. */
export function sortVisits(visits: Visit[]): Visit[] {
  return [...visits].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.doctor?.name ?? '').localeCompare(b.doctor?.name ?? '') ||
      a.tokenNumber - b.tokenNumber
  );
}
