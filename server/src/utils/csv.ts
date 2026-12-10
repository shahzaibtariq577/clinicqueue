/**
 * Small CSV helpers (no library needed).
 *  - A cell with a comma, quote or line break is wrapped in quotes, and quotes inside are doubled.
 *  - A text cell that starts with = + - @ (or a tab / carriage return) gets a ' in front, so Excel
 *    can never run it as a formula. Numbers are written as they are (a negative number stays a number).
 *  - Lines end with CRLF, which Excel expects.
 */
export type CsvValue = string | number | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: CsvValue[][]): string {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Makes a safe file name part (letters, digits, dash, underscore). */
export const fileSafe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '');
