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
