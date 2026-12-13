import { Types } from 'mongoose';
import { Bill, PayMethod } from '../models/Bill';
import { Clinic } from '../models/Clinic';
import { Patient } from '../models/Patient';
import { User } from '../models/User';
import { Visit } from '../models/Visit';
import { AppError } from '../utils/AppError';
import { DayRange, dateFilter } from '../utils/billingRange';
import { toCsv } from '../utils/csv';
import { clinicDateTime, readablePhone, receiptLabel } from '../utils/money';
import { addDays, todayString } from '../utils/date';
import { financialTotals } from './financial.service';

// Everything here only READS bills. Reports, exports and receipts can never change a payment.
// Every query is filtered by the clinicId that comes from the login token (never from the browser).

export const METHOD_LABEL: Record<PayMethod, string> = {
  cash: 'Cash',
  bank_transfer: 'Bank Transfer',
  easypaisa: 'Easypaisa',
  jazzcash: 'JazzCash',
  card: 'Card',
  other: 'Other',
  online: 'Online wallet (old)',
};

/** One payment with the names filled in. */
export interface PaymentRecord {
  paymentId: string;
  receiptNumber: number;
  receipt: string; // "R-00012"
  visitId: string;
  date: string; // clinic-local day, "2026-12-11"
  paidAt: Date;
  patientName: string;
  patientPhone: string;
  doctorId: string;
  doctorName: string;
  token: number;
  fee: number; // fee snapshot saved when the payment was made
  discount: number;
  amount: number;
  method: PayMethod;
  status: 'Paid';
}

export interface DoctorTotal {
  doctorId: string;
  doctorName: string;
  patients: number;
  collection: number;
}
export interface MethodTotal {
  method: PayMethod;
  label: string;
  payments: number;
  collection: number;
}
export interface Summary {
  collection: number;
  payments: number;
  averageFee: number;
  grossCollections?:number;
  totalRefunds?:number;
  netCollections?:number;
  totalExpenses?:number;
  netAfterExpenses?:number;
  byDoctor: DoctorTotal[];
  byMethod: MethodTotal[];
}

/** Pure maths on a list of payments (no database), so it is easy to test. */
export function summarizePayments(records: PaymentRecord[]): Summary {
  const doctors = new Map<string, DoctorTotal>();
  const methods = new Map<PayMethod, MethodTotal>();
  let collection = 0;
  let feeSum = 0;

  for (const r of records) {
    collection += r.amount;
    feeSum += r.fee;

    const d = doctors.get(r.doctorId) ?? { doctorId: r.doctorId, doctorName: r.doctorName, patients: 0, collection: 0 };
    d.patients += 1;
    d.collection += r.amount;
    doctors.set(r.doctorId, d);

    const m = methods.get(r.method) ?? { method: r.method, label: METHOD_LABEL[r.method], payments: 0, collection: 0 };
    m.payments += 1;
    m.collection += r.amount;
    methods.set(r.method, m);
  }

  return {
    collection,
    payments: records.length,
    averageFee: records.length ? Math.round(feeSum / records.length) : 0,
    byDoctor: [...doctors.values()].sort((a, b) => b.collection - a.collection || a.doctorName.localeCompare(b.doctorName)),
    byMethod: [...methods.values()].sort((a, b) => b.collection - a.collection),
  };
}

/** Collection for each day of the range (days without payments are 0). At most the last 62 days. */
export function dailyTotals(records: Pick<PaymentRecord, 'date' | 'amount'>[], from: string | null, to: string | null) {
  const days = records.map((r) => r.date).sort();
  const start = from ?? days[0];
  const end = to ?? days[days.length - 1];
  if (!records.length || !start || !end) return [];
  const sums = new Map<string, number>();
  for (const r of records) sums.set(r.date, (sums.get(r.date) ?? 0) + r.amount);
  const out: { date: string; collection: number }[] = [];
  for (let day = end; day >= start && out.length < 62; day = addDays(day, -1)) {
    out.unshift({ date: day, collection: sums.get(day) ?? 0 });
  }
  return out;
}

/** Search by patient name, phone, receipt number ("R-00012" or "12") or token ("#3" or "3"). */
export function matchesSearch(r: PaymentRecord, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  if (q.startsWith('#')) return r.token === Number(q.slice(1));
  const receipt = /^r-?(\d+)$/.exec(q);
  if (receipt) return r.receiptNumber === Number(receipt[1]);
  if (/^[\d\s+-]+$/.test(q)) {
    const digits = q.replace(/\D/g, '');
    const asNumber = Number(digits);
    if (digits.length < 4) return r.token === asNumber || r.receiptNumber === asNumber;
    const phone = r.patientPhone.replace(/\D/g, '');
    const local = readablePhone(r.patientPhone).replace(/\D/g, '');
    return phone.includes(digits) || local.includes(digits) || r.receiptNumber === asNumber;
  }
  return r.patientName.toLowerCase().includes(q);
}

/** All payments of the range, newest first, with patient and doctor names. */
export async function loadPayments(clinicId: string, range: Pick<DayRange, 'from' | 'to'>): Promise<PaymentRecord[]> {
  const bills = await Bill.find({ clinicId, ...dateFilter(range) })
    .sort({ createdAt: -1, receiptNumber: -1 })
    .lean();
  if (bills.length === 0) return [];

  const visits = await Visit.find({ clinicId, _id: { $in: bills.map((b) => b.visitId) } }).lean();
  const visitById = new Map(visits.map((v) => [String(v._id), v]));
  const [patients, doctors] = await Promise.all([
    Patient.find({ clinicId, _id: { $in: visits.map((v) => v.patientId) } }).lean(),
    User.find({ clinicId, _id: { $in: visits.map((v) => v.doctorId) } }).lean(),
  ]);
  const patientById = new Map(patients.map((p) => [String(p._id), p]));
  const doctorById = new Map(doctors.map((d) => [String(d._id), d]));

  return bills.map((b) => {
    const v = visitById.get(String(b.visitId));
    const p = v ? patientById.get(String(v.patientId)) : undefined;
    const d = v ? doctorById.get(String(v.doctorId)) : undefined;
    return {
      paymentId: String(b._id),
      receiptNumber: b.receiptNumber,
      receipt: receiptLabel(b.receiptNumber),
      visitId: String(b.visitId),
      date: b.date,
      paidAt: b.createdAt,
      patientName: p?.name ?? 'Unknown',
      patientPhone: p?.phone ?? '',
      doctorId: v ? String(v.doctorId) : 'unknown',
      doctorName: d?.name ?? 'Unknown',
      token: v?.tokenNumber ?? 0,
      fee: b.fee,
      discount: b.discount,
      amount: b.amount,
      method: b.method,
      status: 'Paid' as const,
    };
  });
}

/** Fast totals for one day range (used for the "today" and "this month" cards). */
async function totalsFor(clinicId: string, from: string, to: string) {
  const [row] = await Bill.aggregate<{ collection: number; payments: number }>([
    { $match: { clinicId: new Types.ObjectId(clinicId), date: { $gte: from, $lte: to } } },
    { $group: { _id: null, collection: { $sum: '$amount' }, payments: { $sum: 1 } } },
  ]);
  return { collection: row?.collection ?? 0, payments: row?.payments ?? 0 };
}

export async function getSummary(clinicId: string, range: DayRange) {
  const today = todayString();
  const [records, todayTotals, monthTotals] = await Promise.all([
    loadPayments(clinicId, range),
    totalsFor(clinicId, today, today),
    totalsFor(clinicId, `${today.slice(0, 7)}-01`, today),
  ]);
  const selected = summarizePayments(records);
  const financial = await financialTotals(clinicId,range.from,range.to);
  return {
    range: { preset: range.preset, from: range.from, to: range.to, label: range.label, fileLabel: range.fileLabel },
    cards: {
      todayCollection: todayTotals.collection,
      monthCollection: monthTotals.collection,
      paymentsToday: todayTotals.payments,
      averageFee: selected.averageFee, // follows the selected date range
    },
    selected: { collection: selected.collection, payments: selected.payments, averageFee: selected.averageFee, ...financial },
    daily: dailyTotals(records, range.from, range.to),
    byDoctor: selected.byDoctor,
    byMethod: selected.byMethod,
  };
}

export async function getPayments(clinicId: string, range: DayRange, page: number, pageSize: number, search = '') {
  const records = (await loadPayments(clinicId, range)).filter((r) => matchesSearch(r, search));
  const total = records.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const rows = records.slice((safePage - 1) * pageSize, safePage * pageSize).map((r) => ({
    paymentId: r.paymentId,
    receiptNumber: r.receiptNumber,
    receipt: r.receipt,
    visitId: r.visitId,
    patientName: r.patientName,
    doctorName: r.doctorName,
    token: r.token,
    paidAt: r.paidAt,
    fee: r.fee,
    discount: r.discount,
    amount: r.amount,
    method: r.method,
    methodLabel: METHOD_LABEL[r.method],
    status: r.status,
  }));
  return { rows, page: safePage, pageSize, total, totalPages };
}

// ---------- CSV ----------

export const CSV_HEADINGS = [
  'Receipt Number',
  'Patient Name',
  'Patient Phone',
  'Doctor Name',
  'Token/Visit Number',
  'Payment Date',
  'Consultation Fee',
  'Amount Paid',
  'Payment Method',
  'Payment Status',
];

export function paymentsToCsv(records: PaymentRecord[]): string {
  const rows = records.map((r) => [
    r.receipt,
    r.patientName,
    readablePhone(r.patientPhone),
    r.doctorName,
    r.token,
    clinicDateTime(r.paidAt),
    r.fee,
    r.amount,
    METHOD_LABEL[r.method],
    r.status,
  ]);
  // The leading BOM tells Microsoft Excel the file is UTF-8, so non-English names stay readable.
  return '﻿' + toCsv([CSV_HEADINGS, ...rows]);
}

export async function buildCsv(clinicId: string, range: DayRange) {
  const [records, clinic] = await Promise.all([loadPayments(clinicId, range), Clinic.findById(clinicId)]);
  const safeName = (clinic?.name ?? '').replace(/[^A-Za-z0-9]/g, '') || 'Clinic';
  return { csv: paymentsToCsv(records), fileName: `${safeName}_Billing_${range.fileLabel}.csv` };
}

// ---------- Receipts ----------

export async function getReceipt(clinicId: string, receiptNumber: number) {
  const bill = await Bill.findOne({ clinicId, receiptNumber }).lean();
  if (!bill) throw new AppError(404, 'Receipt not found');
  const [visit, clinic] = await Promise.all([Visit.findOne({ _id: bill.visitId, clinicId }).lean(), Clinic.findById(clinicId).lean()]);
  const [patient, doctor] = await Promise.all([
    visit ? Patient.findOne({ _id: visit.patientId, clinicId }).lean() : null,
    visit ? User.findOne({ _id: visit.doctorId, clinicId }).lean() : null,
  ]);
  return {
    receiptNumber: bill.receiptNumber,
    receipt: receiptLabel(bill.receiptNumber),
    clinic: { name: clinic?.name ?? '', phone: clinic?.phone ?? '', address: clinic?.address ?? '', logoUrl: clinic?.settings?.logoUrl ?? '', receiptFooter: clinic?.settings?.receiptFooter ?? '', currency: clinic?.settings?.currency ?? 'PKR' },
    patientName: patient?.name ?? 'Unknown',
    patientPhone: patient?.phone ? readablePhone(patient.phone) : '',
    doctorName: doctor?.name ?? 'Unknown',
    token: visit?.tokenNumber ?? 0,
    visitDate: bill.date,
    fee: bill.fee, // the fee that was charged on that day, even if the doctor's fee changed later
    discount: bill.discount,
    amount: bill.amount,
    method: bill.method,
    methodLabel: METHOD_LABEL[bill.method],
    paidAt: bill.createdAt,
    paidAtText: clinicDateTime(bill.createdAt),
  };
}
export type ReceiptData = Awaited<ReturnType<typeof getReceipt>>;

