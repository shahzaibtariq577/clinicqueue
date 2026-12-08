import { z } from 'zod';
import { VISIT_STATUSES } from '../models/Visit';
import { OBJECT_ID_REGEX } from '../utils/objectId';

const objectId = z.string().regex(OBJECT_ID_REGEX, 'Invalid id');

export const createVisitSchema = z.object({
  patientId: objectId,
  doctorId: objectId,
});

// "waiting" is not allowed here: a visit can never go back to waiting.
export const changeStatusSchema = z.object({
  status: z.enum(['called', 'in_consultation', 'done', 'no_show', 'cancelled']),
});

export const listVisitsQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must look like 2026-12-08')
    .optional(),
  doctorId: objectId.optional(),
  status: z.enum(VISIT_STATUSES).optional(),
});

export type CreateVisitInput = z.infer<typeof createVisitSchema>;
export type ListVisitsQuery = z.infer<typeof listVisitsQuerySchema>;
