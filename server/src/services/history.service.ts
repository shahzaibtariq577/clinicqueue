import { Types } from 'mongoose';
import { Role, User } from '../models/User';
import { Prescription } from '../models/Prescription';
import { Visit } from '../models/Visit';
import { AppError } from '../utils/AppError';
import { isObjectId } from '../utils/objectId';
import { Patient } from '../models/Patient';

export interface HistoryOptions {
  page: number;
  pageSize: number;
  scope?: 'mine' | 'all';
}

/**
 * A patient's earlier FINISHED visits (status "done") with their notes, newest first, one page at a time.
 * Only for doctor and admin (the route checks that). Only inside the caller's own clinic.
 *
 * Privacy:
 *  - A doctor sees only their OWN visits by default (scope "mine").
 *  - A doctor may ask for scope "all" to also read other doctors' notes; each entry carries the doctor's name.
 *  - The admin always sees the whole clinic.
 * `otherDoctorsVisits` tells a doctor how many finished visits belong to other doctors (a number only, no notes).
 */
export async function getPatientHistory(
  auth: { userId: string; clinicId: string; role: Role },
  patientId: string,
  options: HistoryOptions
) {
  const { clinicId } = auth;
  if (!isObjectId(patientId)) throw new AppError(404, 'Patient not found');
  const patient = await Patient.exists({ _id: patientId, clinicId });
  if (!patient) throw new AppError(404, 'Patient not found');

  const isDoctor = auth.role === 'doctor';
  const scope: 'mine' | 'all' = isDoctor ? (options.scope ?? 'mine') : 'all';

  const base = {
    clinicId: new Types.ObjectId(clinicId),
    patientId: new Types.ObjectId(patientId),
    status: 'done' as const,
  };
  const filter = scope === 'mine' ? { ...base, doctorId: new Types.ObjectId(auth.userId) } : base;

  const [total, otherDoctorsVisits] = await Promise.all([
    Visit.countDocuments(filter),
    isDoctor ? Visit.countDocuments({ ...base, doctorId: { $ne: new Types.ObjectId(auth.userId) } }) : Promise.resolve(0),
  ]);

  const pageSize = options.pageSize;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(options.page, totalPages);

  const visits = await Visit.find(filter)
    .sort({ date: -1, tokenNumber: -1, _id: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize);

  const doctorIds = [...new Set(visits.map((v) => String(v.doctorId)))];
  const prescriptions = await Prescription.find({ clinicId, visitId: { $in: visits.map((v) => v._id) } }).select('visitId items advice versions');
  const rxByVisit = new Map(prescriptions.map((rx) => [String(rx.visitId), rx]));
  const doctors = await User.find({ clinicId, _id: { $in: doctorIds } });
  const nameById = new Map(doctors.map((d) => [d.id as string, d.name as string]));

  return {
    history: visits.map((v) => ({
      id: v.id as string,
      date: v.date,
      tokenNumber: v.tokenNumber,
      startedAt: v.startedAt ?? null,
      completedAt: v.completedAt ?? null,
      doctor: { id: String(v.doctorId), name: nameById.get(String(v.doctorId)) ?? 'Unknown' },
      notes: v.notes,
      consultation: v.consultation ?? null,
      prescription: rxByVisit.has(String(v._id)) ? {
        items: rxByVisit.get(String(v._id))!.items.map((item) => ({
          name: item.name, dose: item.dose, dosageForm: item.dosageForm ?? '', route: item.route ?? '',
          frequency: item.frequency, days: item.days ?? null, quantity: item.quantity ?? '', instructions: item.instructions,
        })),
        advice: rxByVisit.get(String(v._id))!.advice,
      } : null,
    })),
    page,
    pageSize,
    total,
    totalPages,
    scope,
    otherDoctorsVisits,
  };
}
