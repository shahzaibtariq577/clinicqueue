import { Types } from 'mongoose';
import { User } from '../models/User';
import { Visit } from '../models/Visit';
import { AppError } from '../utils/AppError';
import { isObjectId } from '../utils/objectId';
import { Patient } from '../models/Patient';

/**
 * A patient's earlier FINISHED visits (status "done") with their notes, newest first.
 * Only for doctor and admin (the route checks that). Only inside the caller's own clinic.
 */
export async function getPatientHistory(clinicId: string, patientId: string) {
  if (!isObjectId(patientId)) throw new AppError(404, 'Patient not found');
  const patient = await Patient.exists({ _id: patientId, clinicId });
  if (!patient) throw new AppError(404, 'Patient not found');

  const visits = await Visit.find({
    clinicId: new Types.ObjectId(clinicId),
    patientId: new Types.ObjectId(patientId),
    status: 'done',
  })
    .sort({ date: -1, tokenNumber: -1 })
    .limit(20);

  const doctorIds = [...new Set(visits.map((v) => String(v.doctorId)))];
  const doctors = await User.find({ clinicId, _id: { $in: doctorIds } });
  const nameById = new Map(doctors.map((d) => [d.id as string, d.name as string]));

  return visits.map((v) => ({
    id: v.id as string,
    date: v.date,
    tokenNumber: v.tokenNumber,
    startedAt: v.startedAt ?? null,
    completedAt: v.completedAt ?? null,
    doctor: { id: String(v.doctorId), name: nameById.get(String(v.doctorId)) ?? 'Unknown' },
    notes: v.notes,
  }));
}
