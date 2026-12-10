import { Types } from 'mongoose';
import { Role, User } from '../models/User';
import { Visit } from '../models/Visit';
import { AppError } from '../utils/AppError';
import { toCsv } from '../utils/csv';
import { addDays, daysInRange, todayString } from '../utils/date';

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
 * Report for a range of clinic-local days, both ends included (default: today only).
 * Visit.date is already the clinic-local day, so "YYYY-MM-DD" strings compare correctly
 * and no time-zone maths is needed. Only this clinic's visits are ever read.
 * With `onlyDoctorId`, only that doctor's visits are read (used for the doctor's own report).
 */
export async function dailyReport(
  clinicId: string,
  from?: string,
  to?: string,
  onlyDoctorId?: string
): Promise<DailyReport> {
  const first = from ?? todayString();
  const last = to ?? first;
  const rows: Row[] = await Visit.find({
    clinicId: new Types.ObjectId(clinicId),
    date: { $gte: first, $lte: last },
    ...(onlyDoctorId ? { doctorId: new Types.ObjectId(onlyDoctorId) } : {}),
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

interface Auth {
  userId: string;
  clinicId: string;
  role: Role;
}

/**
 * Who sees what in the daily report. The role and ids come from the login token, never from the request.
 *  - admin: any day or range, every doctor.
 *  - receptionist: today only (asking for any other day is refused with 403).
 *  - doctor: any day or range, but only their own visits (a doctorId in the query changes nothing).
 */
export async function dailyReportFor(auth: Auth, from?: string, to?: string): Promise<DailyReport> {
  const { clinicId, userId, role } = auth;

  if (role === 'admin') return dailyReport(clinicId, from, to);

  if (role === 'doctor') return dailyReport(clinicId, from, to, userId);

  if (role === 'receptionist') {
    const today = todayString();
    if ((from ?? today) !== today || (to ?? today) !== today) {
      throw new AppError(403, "You can only see today's report");
    }
    return dailyReport(clinicId, today, today);
  }

  throw new AppError(403, 'Forbidden');
}

const CSV_HEADER = [
  'From',
  'To',
  'Doctor',
  'Tokens',
  'Seen',
  'No-show',
  'Cancelled',
  'Still open',
  'Avg wait (min)',
  'Avg consultation (min)',
];

/**
 * Turns a report into CSV text: one row per doctor, then an "All doctors" row.
 * The doctor's own report has no "All doctors" row (it would repeat the same numbers).
 * The report is already limited by role, so the CSV can never hold more than the screen shows.
 */
export function reportToCsv(report: DailyReport, role: Role): string {
  const line = (name: string, s: DayStats) => [
    report.from,
    report.to,
    name,
    s.totalTokens,
    s.seen,
    s.noShow,
    s.cancelled,
    s.stillOpen,
    s.avgWaitMinutes,
    s.avgConsultMinutes,
  ];
  const rows = [CSV_HEADER, ...report.doctors.map((d) => line(d.name, d))];
  if (role !== 'doctor') rows.push(line('All doctors', report.total));
  return toCsv(rows);
}

export interface TrendPoint {
  date: string; // "YYYY-MM-DD" (clinic time)
  tokens: number; // every token made that day
  seen: number; // finished (done)
}

export interface TrendReport {
  from: string;
  to: string; // today
  days: number;
  points: TrendPoint[]; // one per day, oldest first, quiet days are zeros
  totalTokens: number;
  totalSeen: number;
}

/** Patients per day for the last `days` days (today included). Only this clinic's visits are read. */
export async function trendReport(clinicId: string, days: number): Promise<TrendReport> {
  const to = todayString();
  const from = addDays(to, -(days - 1));

  const rows: { _id: string; tokens: number; seen: number }[] = await Visit.aggregate([
    { $match: { clinicId: new Types.ObjectId(clinicId), date: { $gte: from, $lte: to } } },
    { $group: { _id: '$date', tokens: { $sum: 1 }, seen: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } } } },
  ]);
  const byDay = new Map(rows.map((r) => [r._id, r]));

  const points: TrendPoint[] = Array.from({ length: days }, (_, i) => {
    const date = addDays(from, i);
    const r = byDay.get(date);
    return { date, tokens: r?.tokens ?? 0, seen: r?.seen ?? 0 };
  });

  return {
    from,
    to,
    days,
    points,
    totalTokens: points.reduce((a, p) => a + p.tokens, 0),
    totalSeen: points.reduce((a, p) => a + p.seen, 0),
  };
}
