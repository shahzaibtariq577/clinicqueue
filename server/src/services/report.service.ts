import { Types } from 'mongoose';
import { User } from '../models/User';
import { Visit } from '../models/Visit';
import { daysInRange, todayString } from '../utils/date';

export interface DayStats {
  totalTokens: number; // every token made that day
  seen: number; // finished (done)
  noShow: number;
  cancelled: number;
  stillOpen: number; // waiting, called or in consultation
  avgWaitMinutes: number | null; // token created -> called (null when nobody was called)
  avgConsultMinutes: number | null; // started -> finished (null when nobody finished)
}

export interface DailyReport {
  date: string; // first day of the range (kept so older clients still work)
  from: string; // first day, "YYYY-MM-DD" (clinic time)
  to: string; // last day, both ends included
  days: number; // how many calendar days the range covers
  total: DayStats;
  doctors: (DayStats & { doctorId: string; name: string })[];
}

interface Row {
  doctorId: Types.ObjectId;
  status: string;
  createdAt: Date;
  calledAt?: Date;
  startedAt?: Date;
  completedAt?: Date;
}

const average = (ms: number[]): number | null =>
  ms.length === 0 ? null : Math.round((ms.reduce((a, b) => a + b, 0) / ms.length / 60000) * 10) / 10;

/** Works out the numbers for one group of visits (one doctor, or all of them). */
function statsOf(rows: Row[]): DayStats {
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const waits = rows.filter((r) => r.calledAt).map((r) => r.calledAt!.getTime() - r.createdAt.getTime());
  const consults = rows
    .filter((r) => r.status === 'done' && r.startedAt && r.completedAt)
    .map((r) => r.completedAt!.getTime() - r.startedAt!.getTime());

  return {
    totalTokens: rows.length,
    seen: count('done'),
    noShow: count('no_show'),
    cancelled: count('cancelled'),
    stillOpen: count('waiting') + count('called') + count('in_consultation'),
    avgWaitMinutes: average(waits),
    avgConsultMinutes: average(consults),
  };
}

/**
 * Admin report for a range of clinic-local days, both ends included (default: today only).
 * Visit.date is already the clinic-local day, so "YYYY-MM-DD" strings compare correctly
 * and no time-zone maths is needed. Only this clinic's visits are ever read.
 */
export async function dailyReport(clinicId: string, from?: string, to?: string): Promise<DailyReport> {
  const first = from ?? todayString();
  const last = to ?? first;
  const rows: Row[] = await Visit.find({
    clinicId: new Types.ObjectId(clinicId),
    date: { $gte: first, $lte: last },
  }).select(
    'doctorId status createdAt calledAt startedAt completedAt'
  );

  const doctorIds = [...new Set(rows.map((r) => r.doctorId.toString()))];
  const users = await User.find({ clinicId, _id: { $in: doctorIds } }).select('name');
  const nameOf = new Map(users.map((u) => [u.id as string, u.name as string]));

  const doctors = doctorIds
    .map((id) => ({
      doctorId: id,
      name: nameOf.get(id) ?? 'Unknown doctor',
      ...statsOf(rows.filter((r) => r.doctorId.toString() === id)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { date: first, from: first, to: last, days: daysInRange(first, last), total: statsOf(rows), doctors };
}
