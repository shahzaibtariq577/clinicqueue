import { Types } from 'mongoose';
import { Appointment } from '../models/Appointment';
import { Bill } from '../models/Bill';
import { Patient } from '../models/Patient';
import { Prescription } from '../models/Prescription';
import { Role, User } from '../models/User';
import { Visit } from '../models/Visit';
import { ProfileListQuery } from '../schemas/patient.schema';
import { AppError } from '../utils/AppError';
import { todayString } from '../utils/date';
import { receiptLabel } from '../utils/money';
import { isObjectId } from '../utils/objectId';
import { METHOD_LABEL } from './billingReport.service';
import { findSamePhone, toDetailedPatient } from './patient.service';

/**
 * Everything on the patient profile page. Every function here:
 *  - only reads (nothing is changed),
 *  - only looks inside the caller's own clinic (clinicId comes from the login token),
 *  - first checks that the patient belongs to that clinic.
 * The routes decide WHO may call them: payments and visits for admin + receptionist, prescriptions for admin only.
 */
interface Auth {
  userId: string;
  clinicId: string;
  role: Role;
}

async function loadPatient(clinicId: string, patientId: string) {
  if (!isObjectId(patientId)) throw new AppError(404, 'Patient not found');
  const patient = await Patient.findOne({ _id: patientId, clinicId });
  if (!patient) throw new AppError(404, 'Patient not found');
  return patient;
}

const cid = (clinicId: string) => new Types.ObjectId(clinicId);

async function doctorNames(clinicId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  const doctors = unique.length ? await User.find({ clinicId, _id: { $in: unique } }).select('name') : [];
  return new Map(doctors.map((d) => [d.id as string, d.name as string]));
}

/** The top of the page: the patient, a few totals, and a warning if another record has the same phone. */
export async function getProfile(auth: Auth, patientId: string) {
  const { clinicId } = auth;
  const patient = await loadPatient(clinicId, patientId);
  const pid = patient._id;

  const visitFilter = { clinicId: cid(clinicId), patientId: pid };
  const [totalVisits, completedVisits, missedVisits, firstVisit, lastVisit, visitIds, nextAppointment, sameAs] = await Promise.all([
    Visit.countDocuments(visitFilter),
    Visit.countDocuments({ ...visitFilter, status: 'done' }),
    Visit.countDocuments({ ...visitFilter, status: { $in: ['no_show', 'cancelled'] } }),
    Visit.findOne(visitFilter).sort({ date: 1, tokenNumber: 1 }).select('date').lean(),
    Visit.findOne(visitFilter).sort({ date: -1, tokenNumber: -1 }).select('date').lean(),
    Visit.find(visitFilter).distinct('_id'),
    Appointment.findOne({ clinicId: cid(clinicId), patientId: pid, status: 'booked', date: { $gte: todayString() } })
      .sort({ date: 1, time: 1 })
      .select('date time')
      .lean(),
    findSamePhone(clinicId, patient.phone, patient.id),
  ]);

  const [bills, prescriptionsCount] = await Promise.all([
    visitIds.length ? Bill.find({ clinicId: cid(clinicId), visitId: { $in: visitIds } }).select('amount').lean() : [],
    // Prescriptions are medical data: the count is only given to the admin.
    auth.role === 'admin' ? Prescription.countDocuments({ clinicId: cid(clinicId), patientId: pid }) : Promise.resolve(null),
  ]);

  return {
    patient: toDetailedPatient(patient),
    summary: {
      totalVisits,
      completedVisits,
      missedVisits, // cancelled + no-show
      firstVisitDate: firstVisit?.date ?? null,
      lastVisitDate: lastVisit?.date ?? null,
      nextAppointment: nextAppointment ? { date: nextAppointment.date, time: nextAppointment.time } : null,
      paymentsCount: bills.length,
      totalPaid: bills.reduce((sum, b) => sum + b.amount, 0),
      prescriptionsCount,
    },
    // Other records with the same phone number (never merged by the system).
    possibleDuplicates: sameAs.map((p) => ({ id: p.id as string, name: p.name, createdAt: p.createdAt })),
  };
}

function paging(query: ProfileListQuery, total: number) {
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(query.page, totalPages);
  return { page, pageSize: query.pageSize, total, totalPages, skip: (page - 1) * query.pageSize };
}

/**
 * Every token (visit) of the patient, newest first, with its status, doctor, payment and (admin only) notes.
 * Notes are medical text: the receptionist never gets them.
 */
export async function listVisits(auth: Auth, patientId: string, query: ProfileListQuery) {
  const { clinicId } = auth;
  const patient = await loadPatient(clinicId, patientId);
  const filter = { clinicId: cid(clinicId), patientId: patient._id };
  const isAdmin = auth.role === 'admin';

  const paged = paging(query, await Visit.countDocuments(filter));
  const visits = await Visit.find(filter)
    .sort({ date: -1, tokenNumber: -1, _id: -1 })
    .skip(paged.skip)
    .limit(paged.pageSize);

  const visitIds = visits.map((v) => v._id);
  const [names, bills, prescriptions] = await Promise.all([
    doctorNames(clinicId, visits.map((v) => String(v.doctorId))),
    visitIds.length ? Bill.find({ clinicId: cid(clinicId), visitId: { $in: visitIds } }).select('visitId receiptNumber amount method').lean() : [],
    isAdmin && visitIds.length ? Prescription.find({ clinicId: cid(clinicId), visitId: { $in: visitIds } }).select('visitId').lean() : [],
  ]);
  const billByVisit = new Map(bills.map((b) => [String(b.visitId), b]));
  const rxVisits = new Set(prescriptions.map((p) => String(p.visitId)));

  return {
    visits: visits.map((v) => {
      const bill = billByVisit.get(v.id as string);
      return {
        id: v.id as string,
        date: v.date,
        tokenNumber: v.tokenNumber,
        status: v.status,
        createdAt: v.createdAt,
        startedAt: v.startedAt ?? null,
        completedAt: v.completedAt ?? null,
        doctor: { id: String(v.doctorId), name: names.get(String(v.doctorId)) ?? 'Unknown' },
        bill: bill ? { receiptNumber: bill.receiptNumber, receipt: receiptLabel(bill.receiptNumber), amount: bill.amount } : null,
        ...(isAdmin ? { hasPrescription: rxVisits.has(v.id as string), notes: v.notes } : {}),
      };
    }),
    page: paged.page,
    pageSize: paged.pageSize,
    total: paged.total,
    totalPages: paged.totalPages,
  };
}

/** Previous prescriptions, newest first. Admin only (checked by the route): this is medical data. */
export async function listPrescriptions(auth: Auth, patientId: string, query: ProfileListQuery) {
  const { clinicId } = auth;
  if (auth.role !== 'admin') throw new AppError(403, 'Forbidden');
  const patient = await loadPatient(clinicId, patientId);
  const filter = { clinicId: cid(clinicId), patientId: patient._id };

  const paged = paging(query, await Prescription.countDocuments(filter));
  const rows = await Prescription.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(paged.skip).limit(paged.pageSize);

  const visitIds = rows.map((r) => r.visitId);
  const [names, visits] = await Promise.all([
    doctorNames(clinicId, rows.map((r) => String(r.doctorId))),
    visitIds.length ? Visit.find({ clinicId: cid(clinicId), _id: { $in: visitIds } }).select('tokenNumber').lean() : [],
  ]);
  const tokenByVisit = new Map(visits.map((v) => [String(v._id), v.tokenNumber]));

  return {
    patientName: patient.name, // used for the activity log label
    prescriptions: rows.map((r) => ({
      id: r.id as string,
      visitId: String(r.visitId),
      date: r.date,
      tokenNumber: tokenByVisit.get(String(r.visitId)) ?? null,
      doctor: { id: String(r.doctorId), name: names.get(String(r.doctorId)) ?? 'Unknown' },
      items: r.items.map((i) => ({ name: i.name, dose: i.dose, frequency: i.frequency, days: i.days ?? null, instructions: i.instructions })),
      advice: r.advice,
      updatedAt: r.updatedAt,
    })),
    page: paged.page,
    pageSize: paged.pageSize,
    total: paged.total,
    totalPages: paged.totalPages,
  };
}

/** Receipts for this patient's visits, newest first, with the total paid. Payment records are never changed here. */
export async function listPayments(auth: Auth, patientId: string, query: ProfileListQuery) {
  const { clinicId } = auth;
  const patient = await loadPatient(clinicId, patientId);

  const visits = await Visit.find({ clinicId: cid(clinicId), patientId: patient._id }).select('tokenNumber doctorId date').lean();
  const visitById = new Map(visits.map((v) => [String(v._id), v]));
  // A patient has a few hundred payments at most, so reading them all keeps the totals simple and exact.
  const bills = visits.length
    ? await Bill.find({ clinicId: cid(clinicId), visitId: { $in: visits.map((v) => v._id) } })
        .sort({ createdAt: -1, receiptNumber: -1 })
        .lean() // the payment screenshot is never selected here
    : [];

  const paged = paging(query, bills.length);
  const pageRows = bills.slice(paged.skip, paged.skip + paged.pageSize);
  const names = await doctorNames(clinicId, pageRows.map((b) => String(visitById.get(String(b.visitId))?.doctorId ?? '')).filter(Boolean));

  return {
    payments: pageRows.map((b) => {
      const v = visitById.get(String(b.visitId));
      return {
        receiptNumber: b.receiptNumber,
        receipt: receiptLabel(b.receiptNumber),
        visitId: String(b.visitId),
        visitDate: b.date,
        paidAt: b.createdAt,
        tokenNumber: v?.tokenNumber ?? null,
        doctorName: v ? (names.get(String(v.doctorId)) ?? 'Unknown') : 'Unknown',
        fee: b.fee,
        discount: b.discount,
        amount: b.amount,
        method: b.method,
        methodLabel: METHOD_LABEL[b.method],
      };
    }),
    totals: {
      payments: bills.length,
      amount: bills.reduce((sum, b) => sum + b.amount, 0),
      discount: bills.reduce((sum, b) => sum + b.discount, 0),
    },
    page: paged.page,
    pageSize: paged.pageSize,
    total: paged.total,
    totalPages: paged.totalPages,
  };
}
