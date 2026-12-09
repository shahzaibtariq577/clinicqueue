import { z } from 'zod';

// "2026-12-08", and it must be a real day (2026-02-31 is refused).
const realDay = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export const dailyReportQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must look like 2026-12-08')
    .refine(realDay, 'That date does not exist')
    .optional(),
});

export type DailyReportQuery = z.infer<typeof dailyReportQuerySchema>;
