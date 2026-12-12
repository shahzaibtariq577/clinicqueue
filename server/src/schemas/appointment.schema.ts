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

const futureDay = day('Date').superRefine((d, ctx) => {
    const today = todayString();
    if (d <= today) {
      ctx.addIssue({ code: 'custom', message: 'Pick a future date. For today, create a token.' });
    } else if (d > addDays(today, MAX_BOOK_DAYS)) {
      ctx.addIssue({ code: 'custom', message: `Pick a date within ${MAX_BOOK_DAYS} days` });
    }
  });

export const createAppointmentSchema = z.object({
  patientId: objectId,
  doctorId: objectId,
  date: futureDay,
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

export const rescheduleSchema = z.object({
  date: futureDay,
  time: createAppointmentSchema.shape.time,
  reason: z.string().trim().min(3, 'Write a short reason').max(200),
});
export const slotsQuerySchema = z.object({ doctorId: objectId, date: futureDay, excludeId: objectId.optional() });
export type RescheduleInput = z.infer<typeof rescheduleSchema>;

export const waitingSchema = z.object({ patientId: objectId, doctorId: objectId, date: futureDay });

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must look like 09:30');
export const scheduleSchema = z.object({
  slotMinutes: z.number().int().min(5).max(120).nullable(),
  days: z
    .array(
      z
        .object({ day: z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']), isOpen: z.boolean(), open: clock, close: clock })
        .refine((d) => !d.isOpen || d.open < d.close, 'Closing time must be after opening time')
    )
    .length(7)
    .refine((a) => new Set(a.map((d) => d.day)).size === 7, 'Each day must appear once')
    .nullable(),
});
