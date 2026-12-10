// Clinics are in Pakistan, so "today" means today in Pakistan time,
// even if the server itself runs in another time zone (Render/Railway use UTC).
const CLINIC_TIMEZONE = 'Asia/Karachi';

/** Returns a day string like "2026-12-08". */
export function todayString(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CLINIC_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** True only for a real calendar day written like "2026-12-08" (so "2026-02-31" is refused). */
export function isRealDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** How many calendar days from `from` to `to`, counting both ends ("2026-01-05" to "2026-01-05" is 1). */
export function daysInRange(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000) + 1;
}

/** Moves a day string by whole days: addDays("2026-03-01", -1) is "2026-02-28". No time zones involved. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
