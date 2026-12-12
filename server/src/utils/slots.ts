import { WEEK_DAYS, WorkingDay } from './clinicSettings';

export const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function hoursFor(week: WorkingDay[], date: string): WorkingDay | undefined {
  const key = WEEK_DAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7];
  return week.find((d) => d.day === key);
}

export function makeSlots(day: WorkingDay, minutes: number): string[] {
  const slots: string[] = [];
  for (let m = toMinutes(day.open); m + minutes <= toMinutes(day.close); m += minutes) slots.push(toTime(m));
  return slots;
}

export const overlaps = (a: string, aMin: number, b: string, bMin: number) =>
  toMinutes(a) < toMinutes(b) + bMin && toMinutes(b) < toMinutes(a) + aMin;
