import { z } from 'zod';

export const registerClinicSchema = z.object({
  clinicName: z.string().trim().min(2).max(100),
  clinicPhone: z.string().trim().min(7).max(20),
  clinicAddress: z.string().trim().min(2).max(200),
  adminName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  password: z.string().min(8).max(100),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(100),
});

export type RegisterClinicInput = z.infer<typeof registerClinicSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
