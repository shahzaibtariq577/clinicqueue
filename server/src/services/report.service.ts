import { Types } from 'mongoose';
import { Appointment } from '../models/Appointment';
import { Bill } from '../models/Bill';
import { Expense, Refund } from '../models/FinancialEntry';
import { Patient } from '../models/Patient';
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

// Management dashboard: clinic-wide indicators for the latest 12 calendar months.
// All collections are explicitly scoped by clinicId. Monetary figures use immutable ledgers.

function monthKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit' }).format(date);
}
function shiftMonth(key: string, offset: number): string {
  const [year, month] = key.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export async function managementReport(clinicId: string) {
  const today = todayString();
  const currentMonth = today.slice(0, 7);
  const firstMonth = shiftMonth(currentMonth, -11);
  const fromDate = `${firstMonth}-01`;
  const fromInstant = new Date(`${fromDate}T00:00:00+05:00`);
  const [patients, visits, appointments, bills, refunds, expenses, doctorUsers, priorPatientIds] = await Promise.all([
    Patient.find({ clinicId, createdAt: { $gte: fromInstant } }).select('createdAt').lean(),
    Visit.find({ clinicId, date: { $gte: fromDate, $lte: today } }).select('patientId doctorId status createdAt').lean(),
    Appointment.find({ clinicId, date: { $gte: fromDate, $lte: today } }).select('status visitId').lean(),
    Bill.find({ clinicId, date: { $gte: fromDate, $lte: today } }).select('date amount').lean(),
    Refund.find({ clinicId, date: { $gte: fromDate, $lte: today } }).select('date amount').lean(),
    Expense.find({ clinicId, date: { $gte: fromDate, $lte: today } }).select('date amount').lean(),
    User.find({ clinicId, role: 'doctor' }).select('name').lean(),
    Visit.distinct('patientId', { clinicId, date: { $lt: fromDate } }),
  ]);
  const months = Array.from({ length: 12 }, (_, i) => shiftMonth(firstMonth, i));
  const monthCounts = new Map(months.map((m) => [m, 0]));
  for (const p of patients) { const key = monthKey(p.createdAt); if (monthCounts.has(key)) monthCounts.set(key, (monthCounts.get(key) ?? 0) + 1); }
  const periodPatientIds = new Set(visits.map((v) => String(v.patientId)));
  const priorPatients = new Set(priorPatientIds.map(String));
  const newPatients = [...periodPatientIds].filter((id) => !priorPatients.has(id)).length;
  const returningPatients = [...periodPatientIds].filter((id) => priorPatients.has(id)).length;
  const doctorNames = new Map(doctorUsers.map((d) => [String(d._id), d.name]));
  const doctorCounts = new Map<string, number>();
  for (const v of visits) doctorCounts.set(String(v.doctorId), (doctorCounts.get(String(v.doctorId)) ?? 0) + 1);
  const doctorVolume = [...doctorCounts].map(([id, count]) => ({ doctorId: id, name: doctorNames.get(id) ?? 'Unknown doctor', patients: count })).sort((a, b) => b.patients - a.patients);
  const hourCounts = new Map<number, number>();
  for (const v of visits) { const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', hourCycle: 'h23' }).format(v.createdAt)); hourCounts.set(hour, (hourCounts.get(hour) ?? 0) + 1); }
  const peakHours = [...hourCounts].map(([hour, count]) => ({ hour: `${String(hour).padStart(2, '0')}:00`, patients: count })).sort((a, b) => b.patients - a.patients).slice(0, 5);
  const attendanceEligible = appointments.filter((a) => a.status === 'converted' || a.status === 'booked');
  const noShowVisitIds = new Set(visits.filter((v) => v.status === 'no_show').map((v) => String(v._id)));
  const attended = attendanceEligible.filter((a) => a.status === 'converted' && a.visitId && !noShowVisitIds.has(String(a.visitId))).length;
  const appointmentAttendanceRate = attendanceEligible.length ? Math.round((attended / attendanceEligible.length) * 1000) / 10 : null;
  const finance = new Map(months.map((m) => [m, { collections: 0, refunds: 0, expenses: 0 }]));
  for (const b of bills) { const r = finance.get(b.date.slice(0, 7)); if (r) r.collections += b.amount; }
  for (const r of refunds) { const m = finance.get(r.date.slice(0, 7)); if (m) m.refunds += r.amount; }
  for (const e of expenses) { const m = finance.get(e.date.slice(0, 7)); if (m) m.expenses += e.amount; }
  return {
    from: fromDate, to: today,
    patientGrowth: months.map((month) => ({ month, newPatients: monthCounts.get(month) ?? 0 })),
    patientType: { newPatients, returningPatients },
    doctorVolume,
    peakHours,
    appointmentAttendanceRate,
    financialTrend: months.map((month) => { const v = finance.get(month)!; return { month, ...v, net: v.collections - v.refunds - v.expenses }; }),
  };
}

export async function managementReportCsv(clinicId: string): Promise<string> {
  const r = await managementReport(clinicId);
  const rows: (string | number | null)[][] = [
    ['Section', 'Period / Name', 'Metric', 'Value'],
    ...r.patientGrowth.map((p) => ['Patient growth', p.month, 'New patient records', p.newPatients]),
    ['Patient type', 'Last 12 months', 'New patients with one visit', r.patientType.newPatients],
    ['Patient type', 'Last 12 months', 'Returning patients', r.patientType.returningPatients],
    ...r.doctorVolume.map((d) => ['Doctor volume', d.name, 'Visits', d.patients]),
    ...r.peakHours.map((h) => ['Peak hours', h.hour, 'Visits', h.patients]),
    ['Appointments', 'Last 12 months', 'Attendance rate (%)', r.appointmentAttendanceRate],
    ...r.financialTrend.map((m) => ['Financial trend', m.month, 'Collections', m.collections]),
    ...r.financialTrend.map((m) => ['Financial trend', m.month, 'Refunds', m.refunds]),
    ...r.financialTrend.map((m) => ['Financial trend', m.month, 'Expenses', m.expenses]),
    ...r.financialTrend.map((m) => ['Financial trend', m.month, 'Net', m.net]),
  ];
  return toCsv(rows);
}
