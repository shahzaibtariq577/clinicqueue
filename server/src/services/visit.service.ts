import crypto from 'crypto';
import { FilterQuery, HydratedDocument, Types } from 'mongoose';
import { Bill } from '../models/Bill';
import { Counter } from '../models/Counter';
import { Patient } from '../models/Patient';
import { patientAge } from '../utils/patientAge';
import { Role, User } from '../models/User';
import { IVisit, Visit, VisitStatus } from '../models/Visit';
import { CreateVisitInput, ListVisitsQuery } from '../schemas/visit.schema';
import { AppError } from '../utils/AppError';
import { todayString } from '../utils/date';
import { isObjectId } from '../utils/objectId';
import { notifyVisitChanged } from '../sockets/emit';

interface Auth {
  userId: string;
  clinicId: string;
  role: Role;
}

// Which status can follow which. Anything else is rejected.
const TRANSITIONS: Record<VisitStatus, VisitStatus[]> = {
  waiting: ['called', 'no_show', 'cancelled'],
  called: ['in_consultation', 'no_show', 'cancelled'],
  in_consultation: ['done'],
  done: [],
  no_show: [],
  cancelled: [],
};

// Which timestamp is filled in automatically for each new status.
const TIMESTAMP_FIELD: Partial<Record<VisitStatus, 'calledAt' | 'startedAt' | 'completedAt'>> = {
  called: 'calledAt',
  in_consultation: 'startedAt',
  done: 'completedAt',
};

// Only doctors call, start and finish (Phase 4). The doctor must also own the visit (checked in changeStatus).
const CAN_MOVE_FORWARD: Role[] = ['doctor'];
const CAN_CANCEL_OR_NO_SHOW: Role[] = ['admin', 'receptionist', 'doctor'];

const ACTIVE_STATUSES: VisitStatus[] = ['waiting', 'called', 'in_consultation'];
const isDuplicate = (e: unknown) => (e as { code?: number } | null)?.code === 11000;

/** Turns visits into safe objects for the API (adds patient and doctor names). */
export async function toVisitDtos(
  clinicId: string,
  visits: HydratedDocument<IVisit>[],
  role: Role
) {
  const patientIds = [...new Set(visits.map((v) => String(v.patientId)))];
  const doctorIds = [...new Set(visits.map((v) => String(v.doctorId)))];

  const [patients, doctors] = await Promise.all([
    Patient.find({ clinicId, _id: { $in: patientIds } }),
    User.find({ clinicId, _id: { $in: doctorIds } }),
  ]);
  const patientById = new Map(patients.map((p) => [p.id as string, p]));
  const doctorById = new Map(doctors.map((d) => [d.id as string, d]));

  return visits.map((v) => {
    const patient = patientById.get(String(v.patientId));
    const doctor = doctorById.get(String(v.doctorId));
    return {
      id: v.id as string,
      date: v.date,
      tokenNumber: v.tokenNumber,
      status: v.status,
      trackingId: v.trackingId,
      createdAt: v.createdAt,
      calledAt: v.calledAt ?? null,
      startedAt: v.startedAt ?? null,
      completedAt: v.completedAt ?? null,
      patient: patient
        ? {
            id: patient.id as string,
            name: patient.name,
            phone: patient.phone,
            age: patientAge(patient),
            gender: patient.gender ?? null,
          }
        : null,
      doctor: doctor ? { id: doctor.id as string, name: doctor.name as string } : null,
      // Medical notes: only the doctor and the admin may see them.
      ...(role === 'doctor' || role === 'admin' ? { notes: v.notes } : {}),
    };
  });
}

export async function createVisit(auth: Auth, input: CreateVisitInput) {
  const { clinicId, role } = auth;

  const patient = await Patient.findOne({ _id: input.patientId, clinicId });
  if (!patient) throw new AppError(404, 'Patient not found');

  const doctor = await User.findOne({
    _id: input.doctorId,
    clinicId,
    role: 'doctor',
    isActive: true,
  });
  if (!doctor) throw new AppError(404, 'Doctor not found');

  const date = todayString();

  const alreadyActive = await Visit.exists({
    clinicId,
    patientId: patient._id,
    doctorId: doctor._id,
    date,
    status: { $in: ACTIVE_STATUSES },
  });
  if (alreadyActive) {
    throw new AppError(409, 'This patient already has an active token with this doctor today');
  }

  // One atomic step: add 1 to the counter (or create it) and get the new number back.
  // Two receptionists at the same moment can never receive the same number.
  const counter = await Counter.findOneAndUpdate(
    { clinicId: patient.clinicId, doctorId: doctor._id, date },
    { $inc: { lastToken: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  const visit = await Visit.create({
    clinicId: patient.clinicId,
    patientId: patient._id,
    doctorId: doctor._id,
    date,
    tokenNumber: counter.lastToken,
    status: 'waiting',
    trackingId: crypto.randomBytes(16).toString('base64url'), // 22 random characters
  });

  await notifyVisitChanged(visit);
  return (await toVisitDtos(clinicId, [visit], role))[0];
}

export async function listVisits(auth: Auth, query: ListVisitsQuery) {
  const { clinicId, userId, role } = auth;

  // One day (default: today), or a range of clinic-local days with both ends included.
  const from = query.from ?? query.to;
  const to = query.to ?? query.from;
  const filter: FilterQuery<IVisit> = {
    clinicId,
    date: from && to ? { $gte: from, $lte: to } : (query.date ?? todayString()),
  };
  // A doctor only ever sees their own queue, whatever doctorId they ask for.
  if (role === 'doctor') {
    filter.doctorId = new Types.ObjectId(userId);
    // Full payment comes first: a patient who has not paid is not in the doctor's queue yet.
    const paid = await Bill.distinct('visitId', { clinicId, date: filter.date });
    filter.$or = [{ status: { $ne: 'waiting' } }, { _id: { $in: paid } }];
  } else if (query.doctorId) filter.doctorId = new Types.ObjectId(query.doctorId);
  if (query.status) filter.status = query.status;

  const visits = await Visit.find(filter).sort({ date: 1, doctorId: 1, tokenNumber: 1 });
  return toVisitDtos(clinicId, visits, role);
}

export async function changeStatus(auth: Auth, visitId: string, to: Exclude<VisitStatus, 'waiting'>) {
  const { clinicId, userId, role } = auth;

  if (!isObjectId(visitId)) throw new AppError(404, 'Token not found');
  const visit = await Visit.findOne({ _id: visitId, clinicId });
  if (!visit) throw new AppError(404, 'Token not found');

  // A doctor can only change their own patients.
  if (role === 'doctor' && String(visit.doctorId) !== userId) throw new AppError(403, 'Forbidden');

  const allowedRoles = to === 'cancelled' || to === 'no_show' ? CAN_CANCEL_OR_NO_SHOW : CAN_MOVE_FORWARD;
  if (!allowedRoles.includes(role)) throw new AppError(403, 'Forbidden');

  if (!TRANSITIONS[visit.status].includes(to)) {
    throw new AppError(409, `Cannot change status from ${visit.status} to ${to}`);
  }

  // The consultation fee must be paid in full before a patient is called or seen.
  if (to === 'called' || to === 'in_consultation') {
    const paid = await Bill.exists({ clinicId, visitId: visit._id });
    if (!paid) throw new AppError(402, 'Payment required: this patient has not paid the consultation fee yet');
  }

  if (to === 'in_consultation') {
    const busy = await Visit.exists({
      clinicId,
      doctorId: visit.doctorId,
      date: visit.date,
      status: 'in_consultation',
    });
    if (busy) throw new AppError(409, 'This doctor already has a patient in consultation');
  }

  const changes: Record<string, unknown> = { status: to };
  const stamp = TIMESTAMP_FIELD[to];
  if (stamp) changes[stamp] = new Date();

  let updated: HydratedDocument<IVisit> | null;
  try {
    // "status: visit.status" in the filter means: only change it if nobody else changed it meanwhile.
    updated = await Visit.findOneAndUpdate(
      { _id: visit._id, clinicId, status: visit.status },
      { $set: changes },
      { new: true }
    );
  } catch (e) {
    // The unique index caught two "start" requests at the same moment.
    if (isDuplicate(e)) throw new AppError(409, 'This doctor already has a patient in consultation');
    throw e;
  }
  if (!updated) throw new AppError(409, 'This token was just changed by someone else. Please refresh.');

  await notifyVisitChanged(updated);
  return (await toVisitDtos(clinicId, [updated], role))[0];
}

/**
 * "Call next": the doctor's lowest waiting token of today becomes "called".
 * It is ONE atomic database step, so two clicks at the same moment can never call the same patient.
 * It uses the same notifyVisitChanged as every other status change, so live screens update.
 */
export async function callNext(auth: Auth) {
  const { clinicId, userId, role } = auth;
  if (role !== 'doctor') throw new AppError(403, 'Forbidden');

  // Only patients who have paid can be called (payments are never deleted, so this list only grows).
  const date = todayString();
  const doctorId = new Types.ObjectId(userId);
  const paid = await Bill.distinct('visitId', { clinicId, date });
  const called = await Visit.findOneAndUpdate(
    { clinicId, doctorId, date, status: 'waiting', _id: { $in: paid } },
    { $set: { status: 'called', calledAt: new Date() } },
    { new: true, sort: { tokenNumber: 1 } }
  );
  if (!called) {
    const unpaid = await Visit.exists({ clinicId, doctorId, date, status: 'waiting' });
    throw new AppError(404, unpaid ? 'No paid patients are waiting. Patients must pay the fee first.' : 'No patients are waiting');
  }

  await notifyVisitChanged(called);
  return (await toVisitDtos(clinicId, [called], role))[0];
}

/**
 * Medical notes: only the visit's own doctor may write them.
 * No socket event: notes do not change anybody's position, and patients never see notes.
 */
export async function updateNotes(auth: Auth, visitId: string, notes: string) {
  const { clinicId, userId, role } = auth;
  if (role !== 'doctor') throw new AppError(403, 'Forbidden');

  if (!isObjectId(visitId)) throw new AppError(404, 'Token not found');
  const visit = await Visit.findOne({ _id: visitId, clinicId });
  if (!visit) throw new AppError(404, 'Token not found');
  if (String(visit.doctorId) !== userId) throw new AppError(403, 'Forbidden');

  const updated = await Visit.findOneAndUpdate({ _id: visit._id, clinicId }, { $set: { notes } }, { new: true });
  if (!updated) throw new AppError(404, 'Token not found');
  return (await toVisitDtos(clinicId, [updated], role))[0];
}
