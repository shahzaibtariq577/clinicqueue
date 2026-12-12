import { z } from 'zod';
import { GENDERS } from '../models/Patient';
import { isRealDay, todayString } from '../utils/date';
import { ageFromDob } from '../utils/patientAge';
import { isValidPakistanMobile, isValidPhone, normalizePhone } from '../utils/phone';

const name = z.string().trim().min(2, 'Name is too short').max(100, 'Name is too long');
const phone = z
  .string()
  .trim()
  .transform(normalizePhone)
  .refine(isValidPakistanMobile, 'Enter a valid mobile number, like 0321-1234567');
const age = z.number().int().min(0).max(120);
const gender = z.enum(GENDERS);

// "YYYY-MM-DD". Must be a real day, not in the future, and not more than 120 years ago.
const dateOfBirth = z
  .string()
  .trim()
  .refine(isRealDay, 'Enter a real date of birth, like 1990-05-17')
  .refine((d) => d <= todayString(), 'Date of birth cannot be in the future')
  .refine((d) => ageFromDob(d) <= 120, 'Date of birth is too far in the past');

const address = z.string().trim().max(300, 'Address is too long (300 letters at most)');

// An emergency contact needs a name and a phone. The phone may be a mobile or a landline (10 to 15 digits).
const emergencyContact = z.object({
  name: z.string().trim().min(2, 'Emergency contact name is too short').max(100, 'Emergency contact name is too long'),
  phone: z
    .string()
    .trim()
    .transform(normalizePhone)
    .refine(isValidPhone, 'Enter a valid emergency contact phone number'),
  relation: z.string().trim().max(50, 'Relation is too long').optional(),
});

export const createPatientSchema = z.object({
  name,
  phone,
  age: age.optional(),
  dateOfBirth: dateOfBirth.optional(),
  gender: gender.optional(),
  address: address.optional(),
  emergencyContact: emergencyContact.optional(),
});

// On update, null (or an empty text) means "clear this optional field".
export const updatePatientSchema = z
  .object({
    name: name.optional(),
    phone: phone.optional(),
    age: age.optional(),
    dateOfBirth: dateOfBirth.nullable().optional(),
    gender: gender.optional(),
    address: address.nullable().optional(),
    emergencyContact: emergencyContact.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'Nothing to update');

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const PATIENT_SORTS = ['newest', 'oldest', 'name'] as const;

// Query for GET /patients. Everything is optional, so the old call "/patients?search=ali" still works.
export const listPatientsQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    gender: gender.optional(),
    ageMin: z.coerce.number().int().min(0).max(120).optional(),
    ageMax: z.coerce.number().int().min(0).max(120).optional(),
    addedFrom: day.optional(),
    addedTo: day.optional(),
    sort: z.enum(PATIENT_SORTS).optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine((q) => q.ageMin === undefined || q.ageMax === undefined || q.ageMin <= q.ageMax, 'Minimum age must not be above maximum age')
  .refine((q) => !q.addedFrom || !q.addedTo || q.addedFrom <= q.addedTo, 'The "added from" day must not be after the "added to" day');

// Query for GET /patients/:id/history. Page numbers start at 1.
export const historyQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  // "mine" = only the logged-in doctor's own visits (default for doctors). "all" = every doctor in the clinic.
  scope: z.enum(['mine', 'all']).optional(),
});

// Query for the lists inside the patient profile (visits, prescriptions, payments).
export const profileListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export type CreatePatientInput = z.infer<typeof createPatientSchema>;
export type UpdatePatientInput = z.infer<typeof updatePatientSchema>;
export type ListPatientsQuery = z.infer<typeof listPatientsQuerySchema>;
export type ProfileListQuery = z.infer<typeof profileListQuerySchema>;
