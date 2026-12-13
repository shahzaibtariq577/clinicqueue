import { FilterQuery, HydratedDocument } from 'mongoose';
import { Appointment, IAppointment } from '../models/Appointment';
import { Clinic } from '../models/Clinic';
import { toPublicClinic } from '../utils/clinicSettings';
import { hoursFor, makeSlots, overlaps } from '../utils/slots';
import { WaitingEntry } from '../models/WaitingEntry';
import { Patient } from '../models/Patient';
import { Visit } from '../models/Visit';
import { Role, User } from '../models/User';
import { CreateAppointmentInput, ListAppointmentsQuery, MAX_LIST_DAYS, RescheduleInput } from '../schemas/appointment.schema';
import { AppError } from '../utils/AppError';
import { addDays, todayString } from '../utils/date';
import { isObjectId } from '../utils/objectId';
import { createVisit } from './visit.service';

interface Auth {
  userId: string;
  clinicId: string;
  role: Role;
}

const isDuplicate = (e: unknown) => (e as { code?: number } | null)?.code === 11000;

/** Safe objects for the API (adds patient and doctor names). */
async function toDtos(clinicId: string, items: HydratedDocument<IAppointment>[]) {
  const patientIds = [...new Set(items.map((a) => String(a.patientId)))];
  const doctorIds = [...new Set(items.map((a) => String(a.doctorId)))];
  const visitIds = items.filter((a) => a.visitId).map((a) => String(a.visitId));
  const [patients, doctors, visits] = await Promise.all([
    Patient.find({ clinicId, _id: { $in: patientIds } }),
    User.find({ clinicId, _id: { $in: doctorIds } }),
    visitIds.length ? Visit.find({ clinicId, _id: { $in: visitIds } }).select('tokenNumber') : [],
  ]);
  const tokenByVisit = new Map(visits.map((v) => [v.id as string, v.tokenNumber]));
  const patientById = new Map(patients.map((p) => [p.id as string, p]));
  const doctorById = new Map(doctors.map((d) => [d.id as string, d]));

  return items.map((a) => {
    const patient = patientById.get(String(a.patientId));
    const doctor = doctorById.get(String(a.doctorId));
    return {
      id: a.id as string,
      date: a.date,
      time: a.time,
      note: a.note,
      status: a.status,
      visitId: a.visitId ? String(a.visitId) : null,
      tokenNumber: a.visitId ? (tokenByVisit.get(String(a.visitId)) ?? null) : null,
      createdAt: a.createdAt,
      reschedules: (a.reschedules ?? []).map(({ fromDate, fromTime, toDate, toTime, reason, at }) => ({ fromDate, fromTime, toDate, toTime, reason, at })),
      patient: patient ? { id: patient.id as string, name: patient.name, phone: patient.phone } : null,
      doctor: doctor ? { id: doctor.id as string, name: doctor.name as string } : null,
    };
  });
}

/** Slot information for one doctor and day. */
async function dayPlan(clinicId: string, doctorId: string, date: string, excludeId?: string) {
  const clinic = await Clinic.findById(clinicId);
  if (!clinic) throw new AppError(404, 'Clinic not found');
  const doctor = await User.findOne({ _id: doctorId, clinicId, role: 'doctor' });
  const settings = toPublicClinic(clinic).settings;
  const minutes = doctor?.slotMinutes ?? settings.defaultConsultMinutes;
  let day = hoursFor(settings.workingHours, date);
  // Doctor hours can only narrow the clinic hours, never extend them.
  const own = doctor?.workDays?.find((d) => d.day === day?.day);
  if (day && own) {
    const open = own.open! > day.open ? own.open! : day.open;
    const close = own.close! < day.close ? own.close! : day.close;
    day = { day: day.day, isOpen: day.isOpen && !!own.isOpen && open < close, open, close };
  }
  if (!day?.isOpen) return { open: false, minutes, all: [] as string[], free: [] as string[] };

  const booked = await Appointment.find({ clinicId, doctorId, date, status: 'booked', time: { $gt: '' } });
  const others = booked.filter((a) => a.id !== excludeId);
  const all = makeSlots(day, minutes);
  const free = all.filter((t) => !others.some((a) => overlaps(t, minutes, a.time, a.duration ?? minutes)));
  return { open: true, minutes, all, free };
}

/** Refuses closed days, times outside the slots and taken times. Returns the slot length. */
async function checkSlot(clinicId: string, doctorId: string, date: string, time: string, excludeId?: string) {
  const plan = await dayPlan(clinicId, doctorId, date, excludeId);
  if (!plan.open) throw new AppError(400, 'The doctor is not available on that day');
  if (time && !plan.all.includes(time)) throw new AppError(400, 'Pick one of the time slots inside clinic hours');
  if (time && !plan.free.includes(time)) throw new AppError(409, 'The doctor is already booked at that time');
  if (!time && !plan.free.length) throw new AppError(409, 'This day is fully booked. Add the patient to the waiting list.');
  return plan.minutes;
}

export async function slots(auth: Auth, doctorId: string, date: string, excludeId?: string) {
  const doctor = await User.exists({ _id: doctorId, clinicId: auth.clinicId, role: 'doctor', isActive: true });
  if (!doctor) throw new AppError(404, 'Doctor not found');
  const plan = await dayPlan(auth.clinicId, doctorId, date, excludeId);
  return { open: plan.open, minutes: plan.minutes, slots: plan.free };
}

const duplicateMessage = (e: unknown) =>
  (e as { keyPattern?: { time?: number } }).keyPattern?.time
    ? 'The doctor is already booked at that time'
    : 'This patient already has an appointment with this doctor on that day';

export async function reschedule(auth: Auth, id: string, input: RescheduleInput) {
  const { clinicId, userId } = auth;
  if (!isObjectId(id)) throw new AppError(404, 'Appointment not found');
  const appt = await Appointment.findOne({ _id: id, clinicId });
  if (!appt) throw new AppError(404, 'Appointment not found');
  if (appt.status !== 'booked') throw new AppError(409, 'This appointment is not open any more. Please refresh.');
  const clinicSettings = await Clinic.findById(clinicId).select('settings.appointmentLeadDays');
  const maxDate = addDays(todayString(), clinicSettings?.settings?.appointmentLeadDays ?? 90);
  if (input.date > maxDate) throw new AppError(400, `Appointments can only be booked ${clinicSettings?.settings?.appointmentLeadDays ?? 90} days ahead`);

  const doctorId = String(appt.doctorId);
  if (!(await User.exists({ _id: doctorId, clinicId, role: 'doctor', isActive: true }))) throw new AppError(404, 'Doctor not found');
  const time = input.time ?? '';
  if (input.date === appt.date && time === appt.time) throw new AppError(400, 'Choose a different date or time');
  const duration = await checkSlot(clinicId, doctorId, input.date, time, id);

  try {
    const updated = await Appointment.findOneAndUpdate(
      { _id: id, clinicId, status: 'booked', date: appt.date, time: appt.time },
      {
        $set: { date: input.date, time, duration },
        $push: { reschedules: { fromDate: appt.date, fromTime: appt.time, toDate: input.date, toTime: time, reason: input.reason, by: userId, at: new Date() } },
      },
      { new: true }
    );
    if (!updated) throw new AppError(409, 'This appointment was just changed by someone else. Please refresh.');
    return (await toDtos(clinicId, [updated]))[0];
  } catch (e) {
    if (isDuplicate(e)) throw new AppError(409, duplicateMessage(e));
    throw e;
  }
}

export async function book(auth: Auth, input: CreateAppointmentInput) {
  const { clinicId, userId } = auth;

  const patient = await Patient.findOne({ _id: input.patientId, clinicId });
  if (!patient) throw new AppError(404, 'Patient not found');

  const doctor = await User.findOne({ _id: input.doctorId, clinicId, role: 'doctor', isActive: true });
  if (!doctor) throw new AppError(404, 'Doctor not found');

  const duration = await checkSlot(clinicId, input.doctorId, input.date, input.time ?? '');
  const clinicSettings = await Clinic.findById(clinicId).select('settings.appointmentLeadDays');
  const maxDate = addDays(todayString(), clinicSettings?.settings?.appointmentLeadDays ?? 90);
  if (input.date > maxDate) throw new AppError(400, `Appointments can only be booked ${clinicSettings?.settings?.appointmentLeadDays ?? 90} days ahead`);

  let appointment: HydratedDocument<IAppointment>;
  try {
    appointment = await Appointment.create({
      clinicId: patient.clinicId,
      patientId: patient._id,
      doctorId: doctor._id,
      date: input.date,
      time: input.time ?? '',
      note: input.note,
      duration,
      status: 'booked',
      createdBy: userId,
    });
  } catch (e) {
    if (isDuplicate(e)) throw new AppError(409, duplicateMessage(e));
    throw e;
  }
  await WaitingEntry.updateOne(
    { clinicId, patientId: patient._id, doctorId: doctor._id, date: input.date, status: 'waiting' },
    { $set: { status: 'booked' } }
  );
  return (await toDtos(clinicId, [appointment]))[0];
}

export async function list(auth: Auth, query: ListAppointmentsQuery) {
  const { clinicId } = auth;
  // Default: today and the next 30 days.
  const from = query.from ?? todayString();
  const to = query.to ?? addDays(from, Math.min(30, MAX_LIST_DAYS - 1));
  if (from > to) throw new AppError(400, 'From date must be on or before the To date');

  const filter: FilterQuery<IAppointment> = { clinicId, date: { $gte: from, $lte: to } };
  if (query.doctorId) filter.doctorId = query.doctorId;
  if (query.status) filter.status = query.status;

  const items = await Appointment.find(filter).sort({ date: 1, time: 1, createdAt: 1 }).limit(2000);
  return toDtos(clinicId, items);
}

/** All appointments of one patient (newest first). Used inside the patient details. */
export async function listForPatient(auth: Auth, patientId: string) {
  const { clinicId } = auth;
  if (!isObjectId(patientId)) throw new AppError(404, 'Patient not found');
  const patient = await Patient.exists({ _id: patientId, clinicId });
  if (!patient) throw new AppError(404, 'Patient not found');

  const items = await Appointment.find({ clinicId, patientId }).sort({ date: -1, time: -1, createdAt: -1 }).limit(100);
  return toDtos(clinicId, items);
}

export async function cancel(auth: Auth, id: string) {
  const { clinicId } = auth;
  if (!isObjectId(id)) throw new AppError(404, 'Appointment not found');
  const found = await Appointment.exists({ _id: id, clinicId });
  if (!found) throw new AppError(404, 'Appointment not found');

  // Only an open booking can be cancelled. The filter makes this safe against two clicks at once.
  const updated = await Appointment.findOneAndUpdate(
    { _id: id, clinicId, status: 'booked' },
    { $set: { status: 'cancelled' } },
    { new: true }
  );
  if (!updated) throw new AppError(409, 'This appointment is not open any more. Please refresh.');
  return (await toDtos(clinicId, [updated]))[0];
}

/**
 * Check-in: the patient arrived, so the booked appointment becomes a normal token for today.
 * Step 1: claim the appointment (booked -> converted) in ONE atomic step, so a double click makes only one token.
 * Step 2: create the token with the same code as the "Create token" button.
 * If step 2 fails (for example the patient already has a token), the appointment goes back to "booked".
 */
export async function checkIn(auth: Auth, id: string) {
  const { clinicId } = auth;
  if (!isObjectId(id)) throw new AppError(404, 'Appointment not found');

  const appt = await Appointment.findOne({ _id: id, clinicId });
  if (!appt) throw new AppError(404, 'Appointment not found');
  if (appt.status !== 'booked') throw new AppError(409, 'This appointment is not open any more. Please refresh.');

  const today = todayString();
  if (appt.date > today) throw new AppError(400, `This appointment is for ${appt.date}. You can make the token on that day.`);
  if (appt.date < today) throw new AppError(400, `This appointment was for ${appt.date}. Cancel it and book a new one.`);

  const claimed = await Appointment.findOneAndUpdate(
    { _id: appt._id, clinicId, status: 'booked' },
    { $set: { status: 'converted' } },
    { new: true }
  );
  if (!claimed) throw new AppError(409, 'This appointment was just changed by someone else. Please refresh.');

  try {
    const visit = await createVisit(auth, { patientId: String(appt.patientId), doctorId: String(appt.doctorId) });
    const done = await Appointment.findOneAndUpdate(
      { _id: appt._id, clinicId },
      { $set: { visitId: visit.id } },
      { new: true }
    );
    return { appointment: (await toDtos(clinicId, [done ?? claimed]))[0], visit };
  } catch (e) {
    await Appointment.updateOne({ _id: appt._id, clinicId, status: 'converted' }, { $set: { status: 'booked' } });
    throw e;
  }
}

export async function addWaiting(auth: Auth, input: { patientId: string; doctorId: string; date: string }) {
  const { clinicId, userId } = auth;
  if (!(await Patient.exists({ _id: input.patientId, clinicId }))) throw new AppError(404, 'Patient not found');
  if (!(await User.exists({ _id: input.doctorId, clinicId, role: 'doctor', isActive: true }))) throw new AppError(404, 'Doctor not found');
  const plan = await dayPlan(clinicId, input.doctorId, input.date);
  if (!plan.open) throw new AppError(400, 'The doctor is not available on that day');
  if (plan.free.length) throw new AppError(400, 'This day still has free slots. Book one instead.');
  if (await Appointment.exists({ clinicId, ...input, status: 'booked' })) throw new AppError(409, 'This patient is already booked that day');
  try {
    const entry = await WaitingEntry.create({ clinicId, ...input, createdBy: userId });
    return { id: entry.id as string };
  } catch (e) {
    if (isDuplicate(e)) throw new AppError(409, 'This patient is already on the waiting list');
    throw e;
  }
}

/** Open entries, oldest first. hasSlot is true when a place has become free. */
export async function listWaiting(auth: Auth) {
  const { clinicId } = auth;
  const entries = await WaitingEntry.find({ clinicId, status: 'waiting', date: { $gt: todayString() } }).sort({ date: 1, createdAt: 1 }).limit(100);
  return Promise.all(
    entries.map(async (e) => {
      const [p, d, plan] = await Promise.all([
        Patient.findOne({ _id: e.patientId, clinicId }),
        User.findOne({ _id: e.doctorId, clinicId }),
        dayPlan(clinicId, String(e.doctorId), e.date),
      ]);
      return { id: e.id as string, date: e.date, patient: p?.name ?? 'Unknown', phone: p?.phone ?? '', doctor: d?.name ?? 'Unknown', hasSlot: plan.free.length > 0 };
    })
  );
}

export async function removeWaiting(auth: Auth, id: string) {
  if (!isObjectId(id)) throw new AppError(404, 'Entry not found');
  const done = await WaitingEntry.findOneAndUpdate({ _id: id, clinicId: auth.clinicId, status: 'waiting' }, { $set: { status: 'removed' } });
  if (!done) throw new AppError(404, 'Entry not found');
}

async function findDoctor(clinicId: string, id: string) {
  const doctor = isObjectId(id) ? await User.findOne({ _id: id, clinicId, role: 'doctor' }) : null;
  if (!doctor) throw new AppError(404, 'Doctor not found');
  return doctor;
}

export async function getSchedule(auth: Auth, doctorId: string) {
  const d = await findDoctor(auth.clinicId, doctorId);
  return {
    slotMinutes: d.slotMinutes ?? null,
    days: d.workDays?.length ? d.workDays.map(({ day, isOpen, open, close }) => ({ day, isOpen, open, close })) : null,
  };
}

export async function saveSchedule(auth: Auth, doctorId: string, input: { slotMinutes: number | null; days: object[] | null }) {
  const d = await findDoctor(auth.clinicId, doctorId);
  d.set({ slotMinutes: input.slotMinutes ?? undefined, workDays: input.days ?? undefined });
  await d.save();
  return getSchedule(auth, doctorId);
}
