import { todayString } from './date';

/**
 * Whole years between a birth date and a day, both written like "2026-12-08".
 * Plain text comparison, so no time zone can shift the answer.
 * A person born on 29 Feb has their birthday on 1 March in a normal year.
 */
export function ageFromDob(dob: string, today: string = todayString()): number {
  const [by, bm, bd] = dob.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  let years = ty - by;
  if (tm < bm || (tm === bm && td < bd)) years -= 1;
  return Math.max(0, years);
}

/**
 * The age to show for a patient.
 *  - If a date of birth is saved, the age is worked out from it (so it never gets old).
 *  - Otherwise the age typed by the receptionist is used (old records keep working).
 */
export function patientAge(
  p: { age?: number | null; dateOfBirth?: string | null },
  today: string = todayString()
): number | null {
  if (p.dateOfBirth) return ageFromDob(p.dateOfBirth, today);
  return p.age ?? null;
}

/** "2026-12-08" minus n years, as a day string. 29 Feb moves to 28 Feb when the target year has no 29 Feb. */
export function yearsAgo(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const target = y - n;
  const isLeap = (target % 4 === 0 && target % 100 !== 0) || target % 400 === 0;
  const dd = m === 2 && d === 29 && !isLeap ? 28 : d;
  return `${String(target).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}
