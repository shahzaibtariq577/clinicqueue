import { z } from 'zod';
import { daysInRange, isRealDay } from '../utils/date';

/** The longest report range we allow (about a year). */
export const MAX_REPORT_DAYS = 366;

const day = (what: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${what} must look like 2026-12-08`)
    .refine(isRealDay, `${what} is not a real date`);

/**
 * GET /reports/daily
 *  - ?date=2026-12-08                 one day (the original form, still works)
 *  - ?from=2026-12-01&to=2026-12-08   a range, both ends included (clinic-local days)
 *  - only `from` or only `to`          that single day
 *  - nothing                            today
 * The days are the same clinic-local "YYYY-MM-DD" strings that every visit is stored with,
 * so a range can never be shifted by the server's own time zone.
 */
export const dailyReportQuerySchema = z
  .object({
    date: day('Date').optional(),
    from: day('From date').optional(),
    to: day('To date').optional(),
  })
  .superRefine((q, ctx) => {
    if (q.date && (q.from || q.to)) {
      ctx.addIssue({ code: 'custom', path: ['date'], message: 'Use either date, or from and to' });
      return;
    }
    const from = q.date ?? q.from ?? q.to;
    const to = q.date ?? q.to ?? q.from;
    if (!from || !to) return; // nothing given = today, decided in the service
    if (from > to) {
      ctx.addIssue({ code: 'custom', path: ['from'], message: 'From date must be on or before the To date' });
    } else if (daysInRange(from, to) > MAX_REPORT_DAYS) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: `Pick a range of ${MAX_REPORT_DAYS} days or less` });
    }
  });

export type DailyReportQuery = z.infer<typeof dailyReportQuerySchema>;

/** Turns a validated query into one pair of days (both ends included). Undefined = today. */
export function rangeOf(q: DailyReportQuery): { from?: string; to?: string } {
  const from = q.date ?? q.from ?? q.to;
  const to = q.date ?? q.to ?? q.from;
  return { from, to };
}

/** GET /reports/trend?days=7 or ?days=30 (the last N days, today included). Default 7. */
export const TREND_DAYS = [7, 30] as const;

export const trendQuerySchema = z.object({
  days: z.coerce
    .number()
    .refine((n) => (TREND_DAYS as readonly number[]).includes(n), { message: 'days must be 7 or 30' })
    .default(7),
});

export type TrendQuery = z.infer<typeof trendQuerySchema>;
