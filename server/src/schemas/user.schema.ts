import { z } from 'zod';

// Admins create doctors and receptionists. Additional admins are out of scope for the MVP.
export const createUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  password: z.string().min(8).max(100),
  role: z.enum(['receptionist', 'doctor']),
  speciality: z.string().trim().max(100).optional(),
});

export const updateUserSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    speciality: z.string().trim().max(100),
    isActive: z.boolean(),
    password: z.string().min(8).max(100),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' });

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
