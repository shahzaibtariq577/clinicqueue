import { FilterQuery, HydratedDocument, Types } from 'mongoose';
import { IPatient, Patient } from '../models/Patient';
import { CreatePatientInput, UpdatePatientInput } from '../schemas/patient.schema';
import { AppError } from '../utils/AppError';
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
