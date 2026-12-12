import { z } from 'zod';
import { VISIT_PRIORITIES, VISIT_STATUSES } from '../models/Visit';
import { daysInRange, isRealDay } from '../utils/date';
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

/** The longest range the patient list can show at once (the report totals allow longer). */
export const MAX_LIST_DAYS = 31;

const listDay = (what: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${what} must look like 2026-12-08`)
    .refine(isRealDay, `${what} does not exist`);

export const listVisitsQuerySchema = z
  .object({
    date: listDay('Date').optional(),
    from: listDay('From date').optional(),
    to: listDay('To date').optional(),
    doctorId: objectId.optional(),
    status: z.enum(VISIT_STATUSES).optional(),
  })
  .superRefine((q, ctx) => {
    if (q.date && (q.from || q.to)) {
      ctx.addIssue({ code: 'custom', path: ['date'], message: 'Use either date, or from and to' });
      return;
    }
    const from = q.from ?? q.to;
    const to = q.to ?? q.from;
    if (!from || !to) return;
    if (from > to) {
      ctx.addIssue({ code: 'custom', path: ['from'], message: 'From date must be on or before the To date' });
    } else if (daysInRange(from, to) > MAX_LIST_DAYS) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: `Pick a range of ${MAX_LIST_DAYS} days or less` });
    }
  });

export type CreateVisitInput = z.infer<typeof createVisitSchema>;
export type ListVisitsQuery = z.infer<typeof listVisitsQuerySchema>;

export const reorderVisitSchema = z.object({ direction: z.enum(['up', 'down']), reason: z.string().trim().min(3).max(300) });
export const transferVisitSchema = z.object({ doctorId: objectId, reason: z.string().trim().min(3).max(300) });
export const priorityVisitSchema = z.object({ priority: z.enum(VISIT_PRIORITIES), reason: z.string().trim().min(3).max(300) });
