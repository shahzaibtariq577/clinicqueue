import { FilterQuery, HydratedDocument } from 'mongoose';
import { Appointment, IAppointment } from '../models/Appointment';
import { Patient } from '../models/Patient';
import { Visit } from '../models/Visit';
import { Role, User } from '../models/User';
import { CreateAppointmentInput, ListAppointmentsQuery, MAX_LIST_DAYS } from '../schemas/appointment.schema';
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
      patient: patient ? { id: patient.id as string, name: patient.name, phone: patient.phone } : null,
      doctor: doctor ? { id: doctor.id as string, name: doctor.name as string } : null,
    };
  });
}

export async function book(auth: Auth, input: CreateAppointmentInput) {
  const { clinicId, userId } = auth;

  const patient = await Patient.findOne({ _id: input.patientId, clinicId });
  if (!patient) throw new AppError(404, 'Patient not found');

  const doctor = await User.findOne({ _id: input.doctorId, clinicId, role: 'doctor', isActive: true });
  if (!doctor) throw new AppError(404, 'Doctor not found');

  let appointment: HydratedDocument<IAppointment>;
  try {
    appointment = await Appointment.create({
      clinicId: patient.clinicId,
      patientId: patient._id,
      doctorId: doctor._id,
      date: input.date,
      time: input.time ?? '',
      note: input.note,
      status: 'booked',
      createdBy: userId,
    });
  } catch (e) {
    if (isDuplicate(e)) throw new AppError(409, 'This patient already has an appointment with this doctor on that day');
    throw e;
  }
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

  const items = await Appointment.find(filter).sort({ date: 1, time: 1, createdAt: 1 }).limit(500);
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
