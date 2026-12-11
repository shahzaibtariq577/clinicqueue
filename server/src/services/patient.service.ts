import { FilterQuery, HydratedDocument, Types } from 'mongoose';
import { IPatient, Patient } from '../models/Patient';
import { CreatePatientInput, UpdatePatientInput } from '../schemas/patient.schema';
import { AppError } from '../utils/AppError';
import { toCsv } from '../utils/csv';
import { todayString } from '../utils/date';
import { isObjectId } from '../utils/objectId';

export function toPublicPatient(p: HydratedDocument<IPatient>) {
  return {
    id: p.id as string,
    name: p.name,
    phone: p.phone,
    age: p.age ?? null,
    gender: p.gender ?? null,
    createdAt: p.createdAt,
  };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isDuplicate = (e: unknown) => (e as { code?: number } | null)?.code === 11000;

export async function listPatients(clinicId: string, search?: string) {
  const filter: FilterQuery<IPatient> = { clinicId };

  if (search) {
    const or: FilterQuery<IPatient>[] = [{ name: { $regex: escapeRegex(search), $options: 'i' } }];
    // "0321123" must find "92321123...": drop the leading zero before matching.
    const core = search.replace(/\D/g, '').replace(/^0+/, '');
    if (core.length >= 3) or.push({ phone: { $regex: escapeRegex(core) } });
    filter.$or = or;
  }

  const patients = await Patient.find(filter).sort(search ? { name: 1 } : { createdAt: -1 }).limit(50);
  return patients.map(toPublicPatient);
}

export async function getPatient(clinicId: string, id: string) {
  if (!isObjectId(id)) throw new AppError(404, 'Patient not found');
  const patient = await Patient.findOne({ _id: id, clinicId });
  if (!patient) throw new AppError(404, 'Patient not found');
  return toPublicPatient(patient);
}

export async function createPatient(clinicId: string, data: CreatePatientInput) {
  try {
    const patient = await Patient.create({ ...data, clinicId: new Types.ObjectId(clinicId) });
    return toPublicPatient(patient);
  } catch (e) {
    if (isDuplicate(e)) throw new AppError(409, 'A patient with this phone number already exists');
    throw e;
  }
}

export async function updatePatient(clinicId: string, id: string, data: UpdatePatientInput) {
  if (!isObjectId(id)) throw new AppError(404, 'Patient not found');
  try {
    const patient = await Patient.findOneAndUpdate(
      { _id: id, clinicId },
      { $set: data },
      { new: true, runValidators: true }
    );
    if (!patient) throw new AppError(404, 'Patient not found');
    return toPublicPatient(patient);
  } catch (e) {
    if (isDuplicate(e)) throw new AppError(409, 'A patient with this phone number already exists');
    throw e;
  }
}

const PATIENT_CSV_HEADER = ['Name', 'Phone', 'Age', 'Gender', 'Added on'];

/** "923211234567" -> "0321-1234567". The dash keeps Excel from turning the number into 3.21E+11. */
function csvPhone(phone: string): string {
  return phone.startsWith('92') && phone.length === 12 ? `0${phone.slice(2, 5)}-${phone.slice(5)}` : phone;
}

/**
 * Every patient of this clinic as CSV text (name, phone, age, gender, day added), A to Z.
 * Only this clinic's patients are read. The route allows admin and receptionist only: the file holds names and phones.
 */
export async function patientsCsv(clinicId: string): Promise<string> {
  const patients = await Patient.find({ clinicId: new Types.ObjectId(clinicId) })
    .select('name phone age gender createdAt')
    .sort({ name: 1, createdAt: 1 })
    .collation({ locale: 'en', strength: 2 })
    .lean();

  return toCsv([
    PATIENT_CSV_HEADER,
    ...patients.map((p) => [
      p.name,
      csvPhone(p.phone),
      p.age ?? null,
      p.gender ?? null,
      todayString(p.createdAt), // the day in clinic time (Pakistan)
    ]),
  ]);
}
