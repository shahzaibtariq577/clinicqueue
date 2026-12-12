import { Types } from 'mongoose';
import { Clinic } from '../models/Clinic';
import { Patient } from '../models/Patient';
import { Prescription } from '../models/Prescription';
import { Role, User } from '../models/User';
import { Visit } from '../models/Visit';
import { SavePrescriptionInput } from '../schemas/prescription.schema';
import { AppError } from '../utils/AppError';
import { isObjectId } from '../utils/objectId';
import { patientAge } from '../utils/patientAge';

interface Auth {
  userId: string;
  clinicId: string;
  role: Role;
}

/** Finds the visit inside the caller's clinic. A doctor only gets their own visits. */
async function findVisit(auth: Auth, visitId: string) {
  if (!isObjectId(visitId)) throw new AppError(404, 'Token not found');
  const visit = await Visit.findOne({ _id: visitId, clinicId: auth.clinicId });
  if (!visit) throw new AppError(404, 'Token not found');
  if (auth.role === 'doctor' && String(visit.doctorId) !== auth.userId) throw new AppError(403, 'Forbidden');
  return visit;
}

/** Everything the print page needs: clinic header, patient, doctor, medicines. */
async function toDto(clinicId: string, visit: NonNullable<Awaited<ReturnType<typeof findVisit>>>) {
  const [clinic, patient, doctor, rx] = await Promise.all([
    Clinic.findById(clinicId),
    Patient.findOne({ _id: visit.patientId, clinicId }),
    User.findOne({ _id: visit.doctorId, clinicId }),
    Prescription.findOne({ clinicId, visitId: visit._id }),
  ]);
  return {
    visitId: visit.id as string,
    date: visit.date,
    tokenNumber: visit.tokenNumber,
    clinic: { name: clinic?.name ?? '', phone: clinic?.phone ?? '', address: clinic?.address ?? '' },
    patient: {
      name: patient?.name ?? 'Unknown',
      age: patient ? patientAge(patient) : null,
      gender: patient?.gender ?? null,
    },
    doctor: { name: doctor?.name ?? 'Unknown', speciality: doctor?.speciality ?? null },
    prescription: rx
      ? {
          items: rx.items.map((i) => ({
            name: i.name,
            dose: i.dose,
            frequency: i.frequency,
            days: i.days ?? null,
            instructions: i.instructions,
          })),
          advice: rx.advice,
          updatedAt: rx.updatedAt,
        }
      : null,
  };
}

export async function get(auth: Auth, visitId: string) {
  const visit = await findVisit(auth, visitId);
  return toDto(auth.clinicId, visit);
}

/** Creates the prescription, or replaces it if the doctor edits it again. Only the visit's own doctor. */
export async function save(auth: Auth, visitId: string, input: SavePrescriptionInput) {
  if (auth.role !== 'doctor') throw new AppError(403, 'Forbidden');
  const visit = await findVisit(auth, visitId);
  if (!['in_consultation', 'done'].includes(visit.status)) {
    throw new AppError(409, 'Start the consultation before writing a prescription');
  }
  try {
    await Prescription.findOneAndUpdate(
      { clinicId: auth.clinicId, visitId: visit._id },
      {
        $set: { items: input.items, advice: input.advice },
        $setOnInsert: {
          clinicId: new Types.ObjectId(auth.clinicId),
          visitId: visit._id,
          patientId: visit.patientId,
          doctorId: visit.doctorId,
          date: visit.date,
        },
      },
      { new: true, upsert: true, runValidators: true }
    );
  } catch (err) {
    // Two saves at the same moment: the unique index stopped one. Ask to retry.
    if ((err as { code?: number }).code === 11000) throw new AppError(409, 'Please try saving again');
    throw err;
  }
  return toDto(auth.clinicId, visit);
}
