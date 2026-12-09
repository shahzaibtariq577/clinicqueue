import { z } from 'zod';
import { isRealDay } from '../utils/date';

export const dailyReportQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must look like 2026-12-08')
    .refine(isRealDay, 'That date does not exist')
    .optional(),
});

export type DailyReportQuery = z.infer<typeof dailyReportQuerySchema>;
