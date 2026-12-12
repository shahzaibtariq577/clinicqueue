import { z } from 'zod';

const text = (what: string, max: number) => z.string().trim().max(max, `${what} is too long`).default('');

const itemSchema = z.object({
  name: z.string().trim().min(1, 'Medicine name is required').max(100, 'Medicine name is too long'),
  dose: text('Dose', 50),
  frequency: text('Frequency', 50),
  days: z.number().int().min(1).max(365).nullable().default(null),
  instructions: text('Instructions', 200),
  dosageForm: text('Dosage form', 40),
  route: text('Route', 40),
  quantity: text('Quantity', 40),
});

export const savePrescriptionSchema = z.object({
  items: z.array(itemSchema).min(1, 'Add at least one medicine').max(20, 'At most 20 medicines'),
  advice: text('Advice', 1000),
});

export type SavePrescriptionInput = z.infer<typeof savePrescriptionSchema>;
