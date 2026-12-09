import { z } from 'zod';
import { VISIT_STATUSES } from '../models/Visit';
import { isRealDay } from '../utils/date';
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

// Notes may be empty (that clears them). 5000 characters is plenty for one visit.
export const updateNotesSchema = z.object({
  notes: z.string().max(5000, 'Notes can be at most 5000 characters'),
});

export const listVisitsQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must look like 2026-12-08')
    .refine(isRealDay, 'That date does not exist')
    .optional(),
  doctorId: objectId.optional(),
  status: z.enum(VISIT_STATUSES).optional(),
});

export type CreateVisitInput = z.infer<typeof createVisitSchema>;
export type ListVisitsQuery = z.infer<typeof listVisitsQuerySchema>;
