import { z } from 'zod';
export const saveMedicineSchema = z.object({
  name: z.string().trim().min(1).max(100),
  dosageForm: z.string().trim().max(40).default(''),
  route: z.string().trim().max(40).default(''),
});
