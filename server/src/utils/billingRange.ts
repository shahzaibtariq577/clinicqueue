import { z } from 'zod';
import { addDays, isRealDay, todayString } from './date';
import { AppError } from './AppError';

/**
 * Date filters of the Billing page.
 * Bills store their clinic-local day as text ("2026-12-11"), so a range is just two day strings.
 * Comparing day strings has no time-zone problem: "today" is worked out in Pakistan time (see utils/date.ts).
 */
export const RANGE_PRESETS = ['today', 'yesterday', 'this_week', 'this_month', 'custom', 'all'] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export interface DayRange {
  preset: RangePreset;
  /** First day, inclusive. null = from the very beginning. */
  from: string | null;
  /** Last day, inclusive. null = no end. */
  to: string | null;
  /** Text for headings, e.g. "11 Dec 2026" or "01 Dec 2026 to 11 Dec 2026". */
  label: string;
  /** Safe text for a file name, e.g. "2026-12" or "2026-12-01_to_2026-12-11". */
  fileLabel: string;
}

export const rangeQuerySchema = z.object({
  range: z.enum(RANGE_PRESETS).default('today'),
  from: z.string().optional(),
  to: z.string().optional(),
});
export type RangeQuery = z.infer<typeof rangeQuerySchema>;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-09" -> "09 Dec 2026" (plain text maths, no time zones). */
export function prettyDay(day: string): string {
  const [y, m, d] = day.split('-');
  return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** Monday of the week that contains `day` (the clinic week starts on Monday). */
function mondayOf(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7));
}

export function resolveRange(query: RangeQuery, now: Date = new Date()): DayRange {
  const today = todayString(now);

  switch (query.range) {
    case 'today':
      return { preset: 'today', from: today, to: today, label: prettyDay(today), fileLabel: today };
    case 'yesterday': {
      const y = addDays(today, -1);
      return { preset: 'yesterday', from: y, to: y, label: prettyDay(y), fileLabel: y };
    }
    case 'this_week': {
      const from = mondayOf(today);
      return {
        preset: 'this_week',
        from,
        to: today,
        label: `${prettyDay(from)} to ${prettyDay(today)}`,
        fileLabel: `${from}_to_${today}`,
      };
    }
    case 'this_month': {
      const from = `${today.slice(0, 7)}-01`;
      return {
        preset: 'this_month',
        from,
        to: today,
        label: `${prettyDay(from)} to ${prettyDay(today)}`,
        fileLabel: today.slice(0, 7),
      };
    }
    case 'all':
      return { preset: 'all', from: null, to: null, label: 'All records', fileLabel: 'All' };
    case 'custom': {
      const { from, to } = query;
      if (!from || !to || !isRealDay(from) || !isRealDay(to)) {
        throw new AppError(400, 'Choose a valid start and end date');
      }
      if (from > to) throw new AppError(400, 'The start date must not be after the end date');
      return {
        preset: 'custom',
        from,
        to,
        label: from === to ? prettyDay(from) : `${prettyDay(from)} to ${prettyDay(to)}`,
        fileLabel: from === to ? from : `${from}_to_${to}`,
      };
    }
  }
}

/** The MongoDB filter for the Bill.date field. */
export function dateFilter(range: Pick<DayRange, 'from' | 'to'>): Record<string, unknown> {
  if (!range.from || !range.to) return {};
  return { date: { $gte: range.from, $lte: range.to } };
}
