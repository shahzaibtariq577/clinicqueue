import { FilterQuery, HydratedDocument, Types } from 'mongoose';
import { IPatient, Patient } from '../models/Patient';
import { CreatePatientInput, ListPatientsQuery, UpdatePatientInput } from '../schemas/patient.schema';
import { AppError } from '../utils/AppError';
import { toCsv } from '../utils/csv';
import { todayString } from '../utils/date';
import { isObjectId } from '../utils/objectId';
import { ageFromDob, patientAge, yearsAgo } from '../utils/patientAge';
import { normalizePhone, phoneKey, phoneKeyRegex } from '../utils/phone';

/**
 * The basic patient. Safe for every role that may read patients (the doctor too).
 * `age` is worked out from the date of birth when there is one.
 */
export function toPublicPatient(p: HydratedDocument<IPatient>) {
  return {
    id: p.id as string,
    name: p.name,
    phone: p.phone,
    age: patientAge(p),
    dateOfBirth: p.dateOfBirth ?? null,
    gender: p.gender ?? null,
    createdAt: p.createdAt,
  };
}

/** The basic patient plus address and emergency contact. Only for admin and receptionist. */
export function toDetailedPatient(p: HydratedDocument<IPatient>) {
  return {
    ...toPublicPatient(p),
    address: p.address ?? null,
    emergencyContact: p.emergencyContact
      ? {
          name: p.emergencyContact.name,
          phone: p.emergencyContact.phone,
          relation: p.emergencyContact.relation ?? null,
        }
      : null,
  };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isDuplicate = (e: unknown) => (e as { code?: number } | null)?.code === 11000;
const DUPLICATE_PHONE_MESSAGE = 'A patient with this phone number already exists';

// Pakistan has no daylight saving, so a clinic day is a fixed +05:00 window.
const dayStart = (d: string) => new Date(`${d}T00:00:00+05:00`);
const dayEnd = (d: string) => new Date(`${d}T23:59:59.999+05:00`);

/**
 * Patients of this clinic, with search, filters, sorting and paging.
 * Old calls like "/patients?search=ali" keep working: same defaults as before (50 per page,
 * A to Z while searching, newest first otherwise).
 */
export async function listPatients(clinicId: string, query: ListPatientsQuery = { page: 1, pageSize: 50 }) {
  const { search, gender, ageMin, ageMax, addedFrom, addedTo } = query;
  const and: FilterQuery<IPatient>[] = [];
  const filter: FilterQuery<IPatient> = { clinicId };

  if (search) {
    // Every word typed must appear in the name ("khan ali" finds "Ali Khan").
    const words = search.split(/\s+/).filter(Boolean).slice(0, 5);
    const nameMatch: FilterQuery<IPatient> = { $and: words.map((w) => ({ name: { $regex: escapeRegex(w), $options: 'i' } })) };
    const or: FilterQuery<IPatient>[] = [nameMatch];
    // "0321123" must find "92321123...": drop the leading zero before matching.
    const core = search.replace(/\D/g, '').replace(/^0+/, '');
    if (core.length >= 3) or.push({ phone: { $regex: escapeRegex(core) } });
    and.push({ $or: or });
  }

  if (gender) filter.gender = gender;

  if (ageMin !== undefined || ageMax !== undefined) {
    // A patient WITH a date of birth is matched by that date, so the filter never uses an old typed age.
    // A patient WITHOUT one is matched by the typed age.
    const today = todayString();
    const dob: Record<string, string> = {};
    if (ageMin !== undefined) dob.$lte = yearsAgo(today, ageMin); // at least ageMin years old
    if (ageMax !== undefined) dob.$gt = yearsAgo(today, ageMax + 1); // not yet ageMax + 1
    const typed: Record<string, number> = {};
    if (ageMin !== undefined) typed.$gte = ageMin;
    if (ageMax !== undefined) typed.$lte = ageMax;
    and.push({ $or: [{ dateOfBirth: dob }, { dateOfBirth: null, age: typed }] });
  }

  if (addedFrom || addedTo) {
    filter.createdAt = {
      ...(addedFrom ? { $gte: dayStart(addedFrom) } : {}),
      ...(addedTo ? { $lte: dayEnd(addedTo) } : {}),
    };
  }

  if (and.length) filter.$and = and;

  const sort = query.sort ?? (search ? 'name' : 'newest');
  const order: Record<string, 1 | -1> =
    sort === 'name' ? { name: 1, _id: 1 } : sort === 'oldest' ? { createdAt: 1, _id: 1 } : { createdAt: -1, _id: -1 };

  const total = await Patient.countDocuments(filter);
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(query.page, totalPages);

  let find = Patient.find(filter).sort(order);
  if (sort === 'name') find = find.collation({ locale: 'en', strength: 2 }); // "ali" and "Ali" sort together
  const patients = await find.skip((page - 1) * query.pageSize).limit(query.pageSize);

  return { patients: patients.map(toPublicPatient), total, page, pageSize: query.pageSize, totalPages };
}

export type PublicPatient = ReturnType<typeof toPublicPatient>;
export type DetailedPatient = ReturnType<typeof toDetailedPatient>;

/** One patient. `detailed` adds address and emergency contact (admin and receptionist only). */
export async function getPatient(clinicId: string, id: string, detailed: true): Promise<DetailedPatient>;
export async function getPatient(clinicId: string, id: string, detailed?: false): Promise<PublicPatient>;
export async function getPatient(clinicId: string, id: string, detailed?: boolean): Promise<PublicPatient | DetailedPatient>;
export async function getPatient(clinicId: string, id: string, detailed = false): Promise<PublicPatient | DetailedPatient> {
  if (!isObjectId(id)) throw new AppError(404, 'Patient not found');
  const patient = await Patient.findOne({ _id: id, clinicId });
  if (!patient) throw new AppError(404, 'Patient not found');
  return detailed ? toDetailedPatient(patient) : toPublicPatient(patient);
}

/**
 * Other patients of this clinic with the SAME phone number, even if an older record
 * was saved in another style ("0321-1234567" or "+92 321 1234567"). Never crosses clinics.
 */
export async function findSamePhone(clinicId: string, phone: string, excludeId?: string) {
  const regex = phoneKeyRegex(phone);
  if (!regex) return [];
  const filter: FilterQuery<IPatient> = { clinicId: new Types.ObjectId(clinicId), phone: { $regex: regex } };
  if (excludeId && isObjectId(excludeId)) filter._id = { $ne: new Types.ObjectId(excludeId) };
  return Patient.find(filter).limit(5);
}

export async function createPatient(clinicId: string, data: CreatePatientInput) {
  // An older record saved in another phone style would not be stopped by the database index, so check here too.
  if ((await findSamePhone(clinicId, data.phone)).length > 0) throw new AppError(409, DUPLICATE_PHONE_MESSAGE);

  const doc: Record<string, unknown> = { ...data, clinicId: new Types.ObjectId(clinicId) };
  // With a date of birth, the age is always worked out from it (a typed age is ignored).
  if (data.dateOfBirth) doc.age = ageFromDob(data.dateOfBirth);
  if (!doc.address) delete doc.address; // an empty address is the same as no address
  try {
    const patient = await Patient.create(doc);
    return toDetailedPatient(patient);
  } catch (e) {
    if (isDuplicate(e)) throw new AppError(409, DUPLICATE_PHONE_MESSAGE);
    throw e;
  }
}

export async function updatePatient(clinicId: string, id: string, data: UpdatePatientInput) {
  if (!isObjectId(id)) throw new AppError(404, 'Patient not found');

  const $set: Record<string, unknown> = {};
  const $unset: Record<string, 1> = {};
  const { dateOfBirth, address, emergencyContact, ...plain } = data;
  Object.assign($set, plain);

  if (dateOfBirth) {
    $set.dateOfBirth = dateOfBirth;
    $set.age = ageFromDob(dateOfBirth); // the date of birth wins over a typed age
  } else if (dateOfBirth === null) {
    $unset.dateOfBirth = 1; // the last known age stays saved
  }
  if (address) $set.address = address;
  else if (address === null || address === '') $unset.address = 1;
  if (emergencyContact) $set.emergencyContact = emergencyContact;
  else if (emergencyContact === null) $unset.emergencyContact = 1;

  if (data.phone && (await findSamePhone(clinicId, data.phone, id)).length > 0) {
    throw new AppError(409, DUPLICATE_PHONE_MESSAGE);
  }

  try {
    const patient = await Patient.findOneAndUpdate(
      { _id: id, clinicId },
      { ...(Object.keys($set).length ? { $set } : {}), ...(Object.keys($unset).length ? { $unset } : {}) },
      { new: true, runValidators: true }
    );
    if (!patient) throw new AppError(404, 'Patient not found');
    return toDetailedPatient(patient);
  } catch (e) {
    if (isDuplicate(e)) throw new AppError(409, DUPLICATE_PHONE_MESSAGE);
    throw e;
  }
}

// ---------- Possible duplicates (never merged automatically) ----------

const DUPLICATE_SCAN_LIMIT = 20000;

/**
 * Groups of patients that share one phone number. The phone is compared by its last 10 digits,
 * so "0321-1234567" and "923211234567" count as the same.
 * This only READS. Nothing is changed or merged. New patients cannot create such pairs any more,
 * so this mostly finds older records.
 */
export async function findDuplicateGroups(clinicId: string) {
  const rows = await Patient.find({ clinicId: new Types.ObjectId(clinicId) })
    .select('name phone age dateOfBirth gender createdAt')
    .sort({ createdAt: 1, _id: 1 })
    .limit(DUPLICATE_SCAN_LIMIT + 1)
    .lean();

  const truncated = rows.length > DUPLICATE_SCAN_LIMIT;
  const scanned = truncated ? rows.slice(0, DUPLICATE_SCAN_LIMIT) : rows;

  const byKey = new Map<string, typeof scanned>();
  for (const r of scanned) {
    const key = phoneKey(r.phone);
    if (key.length < 10) continue; // too short to compare safely
    const list = byKey.get(key) ?? [];
    list.push(r);
    byKey.set(key, list);
  }

  const groups = [...byKey.values()]
    .filter((list) => list.length > 1)
    .map((list) => ({
      phone: normalizePhone(list[0].phone),
      patients: list.map((r) => ({
        id: String(r._id),
        name: r.name,
        age: patientAge(r),
        gender: r.gender ?? null,
        createdAt: r.createdAt,
      })),
    }))
    .sort((a, b) => b.patients.length - a.patients.length || a.patients[0].name.localeCompare(b.patients[0].name));

  return { groups, scanned: scanned.length, truncated };
}

const PATIENT_CSV_HEADER = ['Name', 'Phone', 'Age', 'Gender', 'Added on'];

/** "923211234567" -> "0321-1234567". The dash keeps Excel from turning the number into 3.21E+11. */
function csvPhone(phone: string): string {
  return phone.startsWith('92') && phone.length === 12 ? `0${phone.slice(2, 5)}-${phone.slice(5)}` : phone;
}

/**
 * Every patient of this clinic as CSV text (name, phone, age, gender, day added), A to Z.
 * Only this clinic's patients are read. The route allows admin and receptionist only: the file holds names and phones.
 * (The columns are the same as before. The age is worked out from the date of birth when there is one.)
 */
export async function patientsCsv(clinicId: string): Promise<string> {
  const patients = await Patient.find({ clinicId: new Types.ObjectId(clinicId) })
    .select('name phone age dateOfBirth gender createdAt')
    .sort({ name: 1, createdAt: 1 })
    .collation({ locale: 'en', strength: 2 })
    .lean();

  return toCsv([
    PATIENT_CSV_HEADER,
    ...patients.map((p) => [
      p.name,
      csvPhone(p.phone),
      patientAge(p),
      p.gender ?? null,
      todayString(p.createdAt), // the day in clinic time (Pakistan)
    ]),
  ]);
}
