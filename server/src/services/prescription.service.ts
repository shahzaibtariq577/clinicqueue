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
    clinic: { name: clinic?.name ?? '', phone: clinic?.phone ?? '', address: clinic?.address ?? '', logoUrl: clinic?.settings?.logoUrl ?? '', prescriptionFooter: clinic?.settings?.prescriptionFooter ?? '' },
    patient: {
      name: patient?.name ?? 'Unknown',
      phone: patient?.phone ?? '',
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
            dosageForm: i.dosageForm ?? '',
            route: i.route ?? '',
            quantity: i.quantity ?? '',
          })),
          advice: rx.advice,
          versions: (rx.versions ?? []).map((v) => ({ savedAt: v.savedAt, items: v.items, advice: v.advice })),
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
    const existing = await Prescription.findOne({ clinicId: auth.clinicId, visitId: visit._id });
    if (existing) {
      const previousItems = existing.items.map((item) => ({
        name: item.name, dose: item.dose, dosageForm: item.dosageForm ?? '', route: item.route ?? '',
        frequency: item.frequency, days: item.days ?? null, quantity: item.quantity ?? '', instructions: item.instructions,
      }));
      existing.set('versions', [
        ...(existing.versions ?? []),
        { items: previousItems, advice: existing.advice, savedAt: new Date(), savedBy: new Types.ObjectId(auth.userId) },
      ]);
      existing.set('items', input.items);
      existing.set('advice', input.advice);
      await existing.save();
    } else {
      await Prescription.create({
        clinicId: new Types.ObjectId(auth.clinicId),
        visitId: visit._id,
        patientId: visit.patientId,
        doctorId: visit.doctorId,
        date: visit.date,
        items: input.items,
        advice: input.advice,
        versions: [],
      });
    }
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw new AppError(409, 'Please try saving again');
    throw err;
  }
  return toDto(auth.clinicId, visit);
}
