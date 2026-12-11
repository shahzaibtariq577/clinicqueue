/** 18000 -> "18,000" */
export const groupDigits = (n: number): string => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** 18000 -> "Rs 18,000" */
export const rs = (n: number): string => `Rs ${groupDigits(n)}`;

/** "R-00012" */
export const receiptLabel = (n: number): string => `R-${String(n).padStart(5, '0')}`;

const CLINIC_TIMEZONE = 'Asia/Karachi';

const part = (parts: Intl.DateTimeFormatPart[], type: string) => parts.find((p) => p.type === type)?.value ?? '';

/** A moment in clinic (Pakistan) time as "2026-12-11 16:48". */
export function clinicDateTime(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: CLINIC_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return `${part(parts, 'year')}-${part(parts, 'month')}-${part(parts, 'day')} ${part(parts, 'hour')}:${part(parts, 'minute')}`;
}

/** 923211234567 -> "0321-1234567" (text-like, so Excel does not turn it into a number). */
export function readablePhone(phone: string | undefined | null): string {
  if (!phone) return '';
  if (/^92\d{10}$/.test(phone)) return `0${phone.slice(2, 5)}-${phone.slice(5)}`;
  return phone;
}
