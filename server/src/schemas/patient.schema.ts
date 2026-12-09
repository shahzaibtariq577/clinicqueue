import { z } from 'zod';
import { GENDERS } from '../models/Patient';
import { isValidPakistanMobile, normalizePhone } from '../utils/phone';

const name = z.string().trim().min(2, 'Name is too short').max(100, 'Name is too long');
const phone = z
  .string()
  .trim()
  .transform(normalizePhone)
  .refine(isValidPakistanMobile, 'Enter a valid mobile number, like 0321-1234567');
const age = z.number().int().min(0).max(120);
const gender = z.enum(GENDERS);

export const createPatientSchema = z.object({
  name,
  phone,
  age: age.optional(),
  gender: gender.optional(),
});

export const updatePatientSchema = z
  .object({
    name: name.optional(),
    phone: phone.optional(),
    age: age.optional(),
    gender: gender.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'Nothing to update');

export const listPatientsQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
});

// Query for GET /patients/:id/history. Page numbers start at 1.
export const historyQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  // "mine" = only the logged-in doctor's own visits (default for doctors). "all" = every doctor in the clinic.
  scope: z.enum(['mine', 'all']).optional(),
});

export type CreatePatientInput = z.infer<typeof createPatientSchema>;
export type UpdatePatientInput = z.infer<typeof updatePatientSchema>;
