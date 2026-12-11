import { z } from 'zod';
import { APPOINTMENT_STATUSES } from '../models/Appointment';
import { addDays, daysInRange, isRealDay, todayString } from '../utils/date';
import { OBJECT_ID_REGEX } from '../utils/objectId';

const objectId = z.string().regex(OBJECT_ID_REGEX, 'Invalid id');

/** How far ahead a booking may be made. */
export const MAX_BOOK_DAYS = 90;
/** The longest range the list can show at once. */
export const MAX_LIST_DAYS = 185;

const day = (what: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${what} must look like 2026-12-08`)
    .refine(isRealDay, `${what} does not exist`);

export const createAppointmentSchema = z.object({
  patientId: objectId,
  doctorId: objectId,
  date: day('Date').superRefine((d, ctx) => {
    const today = todayString();
    if (d <= today) {
      ctx.addIssue({ code: 'custom', message: 'Pick a future date. For today, create a token.' });
    } else if (d > addDays(today, MAX_BOOK_DAYS)) {
      ctx.addIssue({ code: 'custom', message: `Pick a date within ${MAX_BOOK_DAYS} days` });
    }
  }),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must look like 09:30')
    .optional(),
  note: z.string().trim().max(200, 'Note can be at most 200 characters').default(''),
});

export const listAppointmentsQuerySchema = z
  .object({
    from: day('From date').optional(),
    to: day('To date').optional(),
    doctorId: objectId.optional(),
    status: z.enum(APPOINTMENT_STATUSES).optional(),
  })
  .superRefine((q, ctx) => {
    if (q.from && q.to) {
      if (q.from > q.to) {
        ctx.addIssue({ code: 'custom', path: ['from'], message: 'From date must be on or before the To date' });
      } else if (daysInRange(q.from, q.to) > MAX_LIST_DAYS) {
        ctx.addIssue({ code: 'custom', path: ['to'], message: `Pick a range of ${MAX_LIST_DAYS} days or less` });
      }
    }
  });

export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;
export type ListAppointmentsQuery = z.infer<typeof listAppointmentsQuerySchema>;
