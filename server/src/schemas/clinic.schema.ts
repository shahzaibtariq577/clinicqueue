import { z } from 'zod';
import { WEEK_DAYS } from '../utils/clinicSettings';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time like 09:00');

const workingDay = z
  .object({
    day: z.enum(WEEK_DAYS),
    isOpen: z.boolean(),
    open: time,
    close: time,
  })
  // "HH:MM" strings compare correctly as text. A closed day may keep any times.
  .refine((d) => !d.isOpen || d.close > d.open, {
    message: 'Closing time must be after opening time',
    path: ['close'],
  });

const workingHours = z
  .array(workingDay)
  .length(7, 'Send all 7 days')
  .refine((days) => new Set(days.map((d) => d.day)).size === 7, { message: 'Each day must appear once' });

// Every field is optional, but at least one must be sent. clinicId is never read from the body.
export const updateClinicSettingsSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    phone: z.string().trim().min(7).max(20),
    address: z.string().trim().min(2).max(200),
    defaultConsultMinutes: z.number().int().min(1).max(120),
    doctorFee: z.number().int().min(0).max(1_000_000),
    workingHours,
    logoUrl: z.string().trim().max(500).url().or(z.literal('')),
    currency: z.enum(['PKR', 'USD', 'EUR', 'GBP']),
    timezone: z.string().trim().min(1).max(80),
    appointmentLeadDays: z.number().int().min(1).max(90),
    receiptFooter: z.string().trim().max(300),
    prescriptionFooter: z.string().trim().max(300),
    notifications: z.object({ appointmentReminders: z.boolean(), paymentAlerts: z.boolean(), queueUpdates: z.boolean(), whatsappAppointments: z.boolean().default(true), whatsappReminders: z.boolean().default(true), whatsappFollowUps: z.boolean().default(true), whatsappQueueUpdates: z.boolean().default(true), whatsappTemplates: z.object({ appointmentConfirmation: z.string().max(500), appointmentReminder: z.string().max(500), appointmentRescheduled: z.string().max(500), appointmentCancelled: z.string().max(500), followUp: z.string().max(500), tokenUpdate: z.string().max(500) }).partial().optional() }),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' });

export type UpdateClinicSettingsInput = z.infer<typeof updateClinicSettingsSchema>;
