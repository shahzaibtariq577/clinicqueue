import crypto from 'crypto';
import { FilterQuery, HydratedDocument, Types } from 'mongoose';
import { Bill } from '../models/Bill';
import { Appointment } from '../models/Appointment';
import { Counter } from '../models/Counter';
import { Patient } from '../models/Patient';
import { patientAge } from '../utils/patientAge';
import { Role, User } from '../models/User';
import { IVisit, Visit, VisitPriority, VisitStatus } from '../models/Visit';
import { SaveConsultationInput } from '../schemas/consultation.schema';
import { CreateVisitInput, ListVisitsQuery } from '../schemas/visit.schema';
import { AppError } from '../utils/AppError';
import { todayString } from '../utils/date';
import { isObjectId } from '../utils/objectId';
import { notifyVisitChanged } from '../sockets/emit';

interface Auth {
  userId: string;
  clinicId: string;
  role: Role;
  name?: string;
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


/** Lazily backfill optional queue fields for legacy tokens without changing their token numbers or statuses. */
async function ensureQueueFields(clinicId: string, date: string, doctorId?: string) {
  const filter: FilterQuery<IVisit> = {
    clinicId,
    date,
    $or: [
      { queueOrder: { $exists: false } },
      { priority: { $exists: false } },
      { priorityRank: { $exists: false } },
    ],
  };
  if (doctorId) filter.doctorId = new Types.ObjectId(doctorId);
  const legacy = await Visit.find(filter).select('tokenNumber queueOrder priority priorityRank');
  await Promise.all(legacy.map((v) => {
    const priority = v.priority ?? 'normal';
    const priorityRank = v.priorityRank ?? (priority === 'emergency' ? 2 : priority === 'urgent' ? 1 : 0);
    return Visit.updateOne(
      { _id: v._id, clinicId, date },
      { $set: { queueOrder: v.queueOrder ?? v.tokenNumber, priority, priorityRank } }
    );
  }));
}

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
      queueOrder: v.queueOrder ?? v.tokenNumber,
      priority: v.priority ?? 'normal',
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
      ...(role === 'doctor' || role === 'admin' ? { notes: v.notes, consultation: v.consultation ?? null } : {}),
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

  const existingOrders = await Visit.find({ clinicId, doctorId: doctor._id, date }).select('queueOrder tokenNumber');
  const nextQueueOrder = Math.max(0, ...existingOrders.map((v) => v.queueOrder ?? v.tokenNumber)) + 10;

  const visit = await Visit.create({
    clinicId: patient.clinicId,
    patientId: patient._id,
    doctorId: doctor._id,
    date,
    tokenNumber: counter.lastToken,
    queueOrder: nextQueueOrder,
    priority: 'normal',
    priorityRank: 0,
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
  // Normalize older records for an exact day so their original token order is retained.
  if (typeof filter.date === 'string') await ensureQueueFields(clinicId, filter.date);

  // A doctor only ever sees their own queue, whatever doctorId they ask for.
  if (role === 'doctor') {
    filter.doctorId = new Types.ObjectId(userId);
    // Full payment comes first: a patient who has not paid is not in the doctor's queue yet.
    const paid = await Bill.distinct('visitId', { clinicId, date: filter.date });
    filter.$or = [{ status: { $ne: 'waiting' } }, { _id: { $in: paid } }];
  } else if (query.doctorId) filter.doctorId = new Types.ObjectId(query.doctorId);
  if (query.status) filter.status = query.status;

  const visits = await Visit.find(filter).sort({ date: 1, doctorId: 1, priorityRank: -1, queueOrder: 1, tokenNumber: 1 });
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
  const historyReason = `Status changed from ${visit.status} to ${to}`;
  const stamp = TIMESTAMP_FIELD[to];
  if (stamp) changes[stamp] = new Date();

  let updated: HydratedDocument<IVisit> | null;
  try {
    // "status: visit.status" in the filter means: only change it if nobody else changed it meanwhile.
    updated = await Visit.findOneAndUpdate(
      { _id: visit._id, clinicId, status: visit.status },
      { $set: changes, $push: { queueHistory: { action: 'status', actorId: new Types.ObjectId(userId), actorName: auth.name || 'Staff', actorRole: role, at: new Date(), reason: historyReason, from: visit.status, to } } },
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
 * "Call next": the doctor's next paid token becomes "called" using priority and queue order.
 * It is ONE atomic database step, so two clicks at the same moment can never call the same patient.
 * It uses the same notifyVisitChanged as every other status change, so live screens update.
 */
export async function callNext(auth: Auth) {
  const { clinicId, userId, role } = auth;
  if (role !== 'doctor') throw new AppError(403, 'Forbidden');

  // Only patients who have paid can be called (payments are never deleted, so this list only grows).
  const date = todayString();
  const doctorId = new Types.ObjectId(userId);
  await ensureQueueFields(clinicId, date, userId);
  const paid = await Bill.distinct('visitId', { clinicId, date });
  const called = await Visit.findOneAndUpdate(
    { clinicId, doctorId, date, status: 'waiting', _id: { $in: paid } },
    { $set: { status: 'called', calledAt: new Date() }, $push: { queueHistory: { action: 'status', actorId: new Types.ObjectId(userId), actorName: auth.name || 'Doctor', actorRole: role, at: new Date(), reason: 'Doctor called the next paid patient', from: 'waiting', to: 'called' } } },
    { new: true, sort: { priorityRank: -1, queueOrder: 1, tokenNumber: 1 } }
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
export async function updateConsultation(auth: Auth, visitId: string, input: SaveConsultationInput) {
  if (auth.role !== 'doctor') throw new AppError(403, 'Forbidden');
  if (!isObjectId(visitId)) throw new AppError(404, 'Token not found');
  const visit = await Visit.findOne({ _id: visitId, clinicId: auth.clinicId });
  if (!visit) throw new AppError(404, 'Token not found');
  if (String(visit.doctorId) !== auth.userId) throw new AppError(403, 'Forbidden');
  if (!['in_consultation', 'done'].includes(visit.status)) throw new AppError(409, 'Start the consultation before saving clinical details');
  visit.consultation = { ...input, updatedAt: new Date() };
  await visit.save();
  return (await toVisitDtos(auth.clinicId, [visit], auth.role))[0];
}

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


function requireQueueManager(auth: Auth) {
  if (auth.role !== 'admin' && auth.role !== 'receptionist') throw new AppError(403, 'Only authorized reception staff can manage queue order, transfers or priority');
}

function historyEntry(auth: Auth, action: 'reorder' | 'transfer' | 'priority', reason: string, from?: string, to?: string) {
  return {
    action,
    actorId: new Types.ObjectId(auth.userId),
    actorName: auth.name || 'Staff',
    actorRole: auth.role,
    at: new Date(),
    reason: reason.trim(),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
}

/** Returns the token's operational history. Medical notes and patient details are never included. */
export async function getQueueHistory(auth: Auth, visitId: string) {
  if (!isObjectId(visitId)) throw new AppError(404, 'Token not found');
  const visit = await Visit.findOne({ _id: visitId, clinicId: auth.clinicId }).select('doctorId queueHistory tokenNumber');
  if (!visit) throw new AppError(404, 'Token not found');
  if (auth.role === 'doctor' && String(visit.doctorId) !== auth.userId) throw new AppError(403, 'Forbidden');
  return { history: (visit.queueHistory ?? []).map((h) => ({
    action: h.action, actorName: h.actorName, actorRole: h.actorRole, at: h.at,
    reason: h.reason, from: h.from ?? null, to: h.to ?? null,
  })) };
}

/** Move a waiting token one place in the current priority-aware queue. Printed token numbers never change. */
export async function reorderWaitingVisit(auth: Auth, visitId: string, direction: 'up' | 'down', reason: string) {
  requireQueueManager(auth);
  if (!isObjectId(visitId)) throw new AppError(404, 'Token not found');
  const visit = await Visit.findOne({ _id: visitId, clinicId: auth.clinicId });
  if (!visit) throw new AppError(404, 'Token not found');
  if (visit.status !== 'waiting') throw new AppError(409, 'Only waiting patients can be reordered');
  await ensureQueueFields(auth.clinicId, visit.date, String(visit.doctorId));
  const queue = await Visit.find({ clinicId: auth.clinicId, doctorId: visit.doctorId, date: visit.date, status: 'waiting' })
    .sort({ priorityRank: -1, queueOrder: 1, tokenNumber: 1 });
  const index = queue.findIndex((v) => String(v._id) === visitId);
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || targetIndex < 0 || targetIndex >= queue.length) throw new AppError(409, 'This patient is already at that end of the queue');
  const rankOf = (v: HydratedDocument<IVisit>) => v.priorityRank ?? (v.priority === 'emergency' ? 2 : v.priority === 'urgent' ? 1 : 0);
  if (rankOf(queue[index]) !== rankOf(queue[targetIndex])) throw new AppError(409, 'Reordering is allowed within the same priority category. Change priority separately to move between categories.');
  const samePriority = queue.filter((v) => rankOf(v) === rankOf(visit));
  const localIndex = samePriority.findIndex((v) => String(v._id) === visitId);
  const localTarget = direction === 'up' ? localIndex - 1 : localIndex + 1;
  if (localTarget < 0 || localTarget >= samePriority.length) throw new AppError(409, 'This patient is already at that end of the priority queue');
  const reordered = [...samePriority];
  [reordered[localIndex], reordered[localTarget]] = [reordered[localTarget], reordered[localIndex]];
  // Normalize the whole waiting queue so older records without queueOrder remain compatible.
  await Promise.all(reordered.map((v, i) => Visit.updateOne(
    { _id: v._id, clinicId: auth.clinicId, status: 'waiting' },
    { $set: { queueOrder: (i + 1) * 10 } }
  )));
  const updated = await Visit.findOneAndUpdate(
    { _id: visit._id, clinicId: auth.clinicId, status: 'waiting' },
    { $push: { queueHistory: historyEntry(auth, 'reorder', reason, String(localIndex + 1), String(localTarget + 1)) } },
    { new: true }
  );
  if (!updated) throw new AppError(409, 'This token changed while the queue was being reordered. Please refresh.');
  await notifyVisitChanged(updated);
  return (await toVisitDtos(auth.clinicId, [updated], auth.role))[0];
}

/** Set priority. Priority changes affect queue order but never bypass payment or consultation rules. */
export async function setVisitPriority(auth: Auth, visitId: string, priority: VisitPriority, reason: string) {
  requireQueueManager(auth);
  if (!isObjectId(visitId)) throw new AppError(404, 'Token not found');
  const visit = await Visit.findOne({ _id: visitId, clinicId: auth.clinicId });
  if (!visit) throw new AppError(404, 'Token not found');
  if (visit.status !== 'waiting') throw new AppError(409, 'Priority can only be changed while the patient is waiting');
  await ensureQueueFields(auth.clinicId, visit.date, String(visit.doctorId));
  const rank = priority === 'emergency' ? 2 : priority === 'urgent' ? 1 : 0;
  const samePriorityVisits = await Visit.find({ clinicId: auth.clinicId, doctorId: visit.doctorId, date: visit.date, status: 'waiting' })
    .select('priority priorityRank queueOrder tokenNumber');
  const nextOrder = Math.max(0, ...samePriorityVisits
    .filter((v) => (v.priority ?? 'normal') === priority && String(v._id) !== visitId)
    .map((v) => v.queueOrder ?? v.tokenNumber)) + 10;
  const updated = await Visit.findOneAndUpdate(
    { _id: visit._id, clinicId: auth.clinicId, status: 'waiting' },
    { $set: { priority, priorityRank: rank, queueOrder: nextOrder }, $push: { queueHistory: historyEntry(auth, 'priority', reason, visit.priority ?? 'normal', priority) } },
    { new: true }
  );
  if (!updated) throw new AppError(409, 'This token changed while priority was being updated. Please refresh.');
  await notifyVisitChanged(updated);
  return (await toVisitDtos(auth.clinicId, [updated], auth.role))[0];
}

/** Transfer a waiting visit to another doctor in the same clinic. Tracking ID and visit ID stay unchanged. */
export async function transferWaitingVisit(auth: Auth, visitId: string, destinationDoctorId: string, reason: string) {
  requireQueueManager(auth);
  if (!isObjectId(visitId) || !isObjectId(destinationDoctorId)) throw new AppError(404, 'Token or doctor not found');
  const visit = await Visit.findOne({ _id: visitId, clinicId: auth.clinicId });
  if (!visit) throw new AppError(404, 'Token not found');
  if (visit.status !== 'waiting') throw new AppError(409, 'Only waiting patients can be transferred');
  if (String(visit.doctorId) === destinationDoctorId) throw new AppError(400, 'Choose a different doctor');
  const destination = await User.findOne({ _id: destinationDoctorId, clinicId: auth.clinicId, role: 'doctor', isActive: true }).select('_id name');
  if (!destination) throw new AppError(404, 'Destination doctor not found');
  const duplicate = await Visit.exists({ clinicId: auth.clinicId, patientId: visit.patientId, doctorId: destination._id, date: visit.date, status: { $in: ACTIVE_STATUSES } });
  if (duplicate) throw new AppError(409, 'This patient already has an active token with the destination doctor today');
  const counter = await Counter.findOneAndUpdate(
    { clinicId: visit.clinicId, doctorId: destination._id, date: visit.date },
    { $inc: { lastToken: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  await ensureQueueFields(auth.clinicId, visit.date, String(destination._id));
  const destinationVisits = await Visit.find({ clinicId: auth.clinicId, doctorId: destination._id, date: visit.date }).select('queueOrder tokenNumber');
  const nextQueueOrder = Math.max(0, ...destinationVisits.map((v) => v.queueOrder ?? v.tokenNumber)) + 10;
  const oldDoctorId = String(visit.doctorId);
  const oldDoctor = await User.findOne({ _id: visit.doctorId, clinicId: auth.clinicId }).select('name');
  const oldToken = visit.tokenNumber;
  const updated = await Visit.findOneAndUpdate(
    { _id: visit._id, clinicId: auth.clinicId, status: 'waiting', doctorId: visit.doctorId },
    { $set: { doctorId: destination._id, tokenNumber: counter.lastToken, queueOrder: nextQueueOrder },
      $push: { queueHistory: historyEntry(auth, 'transfer', reason, `${oldDoctor?.name ?? oldDoctorId} / #${oldToken}`, `${destination.name} / #${counter.lastToken}`) } },
    { new: true }
  );
  if (!updated) throw new AppError(409, 'This token changed while being transferred. Please refresh.');
  // Keep the converted appointment's doctor consistent with its linked visit.
  await Appointment.updateOne({ clinicId: auth.clinicId, visitId: visit._id }, { $set: { doctorId: destination._id } });
  // Refresh public tracking snapshots for both affected doctor queues. The tracking ID remains the same.
  await notifyVisitChanged({ ...updated.toObject(), doctorId: new Types.ObjectId(oldDoctorId) } as IVisit);
  await notifyVisitChanged(updated);
  return (await toVisitDtos(auth.clinicId, [updated], auth.role))[0];
}
