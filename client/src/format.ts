import { VisitStatus } from './types';

/** The server saves phones like 923211234567. People want to read 03211234567. */
export function formatPhone(phone: string): string {
  if (phone.startsWith('92') && phone.length === 12) return '0' + phone.slice(2);
  return '+' + phone;
}

export const STATUS_LABEL: Record<VisitStatus, string> = {
  waiting: 'Waiting',
  called: 'Called',
  in_consultation: 'In consultation',
  done: 'Done',
  no_show: 'No-show',
  cancelled: 'Cancelled',
};

/** True for a saved phone like 923211234567 (what WhatsApp links need). */
export const isWhatsAppPhone = (phone: string): boolean => /^92\d{10}$/.test(phone);

/**
 * A wa.me link that opens WhatsApp with the message already typed.
 * Nothing is sent by the server: the receptionist presses Send in WhatsApp.
 */
export function whatsappLink(phone: string, message: string): string {
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

/** Same rule as the server: "0321-1234567" -> "923211234567". */
export function normalizePhone(input: string): string {
  let digits = input.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = '92' + digits.slice(1);
  else if (digits.length === 10 && digits.startsWith('3')) digits = '92' + digits;
  return digits;
}

/** True for a Pakistan mobile number the server will accept. */
export const isValidPkMobile = (input: string): boolean => /^923\d{9}$/.test(normalizePhone(input));

const CLINIC_TZ = 'Asia/Karachi';

/** "10:36 AM" in clinic time (Pakistan), whatever the computer's time zone is. */
export function formatClock(iso: string | null | undefined): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: CLINIC_TZ });
}

/** Minutes a patient waited (or has waited so far). Returns null when it cannot be known. */
export function waitMinutes(v: { status: string; createdAt: string; calledAt: string | null }, now: number): number | null {
  const start = new Date(v.createdAt).getTime();
  if (v.status === 'waiting') return Math.max(0, Math.floor((now - start) / 60000));
  if (v.calledAt) return Math.max(0, Math.floor((new Date(v.calledAt).getTime() - start) / 60000));
  return null; // cancelled / no-show before being called
}

export function formatWait(minutes: number | null): string {
  if (minutes === null) return '-';
  if (minutes < 1) return '< 1 min';
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** "2026-12-09" -> "Wed, 09 Dec 2026". The date is already clinic time, so no time-zone shift is applied. */
export function formatDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
    weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

/** A date-time like a patient's registration time, shown as a clinic-time date: "09 Dec 2026". */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: CLINIC_TZ });
}

/** Minutes between two moments, as "12 min". Returns "-" when either is missing. */
export function formatSpan(from: string | null | undefined, to: string | null | undefined): string {
  if (!from || !to) return '-';
  const minutes = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000));
  return formatWait(minutes);
}

/** Elapsed consultation time, updated by the page's shared clock. */
export function formatElapsed(from: string | null | undefined, now: number): string {
  if (!from) return '-';
  const start = new Date(from).getTime();
  if (!Number.isFinite(start)) return '-';
  return formatWait(Math.max(0, Math.floor((now - start) / 60000)));
}

/** "11 Dec 2026, 04:48 PM" in clinic time. */
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: CLINIC_TZ,
  });
}

/** 18000 -> "Rs 18,000" */
let activeCurrency: 'PKR' | 'USD' | 'EUR' | 'GBP' = 'PKR';
export function setCurrency(currency: 'PKR' | 'USD' | 'EUR' | 'GBP' | undefined) { activeCurrency = currency ?? 'PKR'; }
export const rupees = (n: number): string => new Intl.NumberFormat('en-US', { style: 'currency', currency: activeCurrency, maximumFractionDigits: 0 }).format(Math.round(n));

/** Today as "YYYY-MM-DD" in clinic time (Pakistan), the same rule as the server. */
export const todayInClinic = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: CLINIC_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** Whole years between a birth date and a day (both "YYYY-MM-DD"). Same rule as the server. */
export function ageFromDob(dob: string, today: string = todayInClinic()): number {
  const [by, bm, bd] = dob.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  let years = ty - by;
  if (tm < bm || (tm === bm && td < bd)) years -= 1;
  return Math.max(0, years);
}

/**
 * How to write a patient's age: "34 years". Babies under 2 years show months ("8 months") when the date of birth is known.
 * Returns "-" when there is no age at all.
 */
export function ageText(p: { age: number | null; dateOfBirth?: string | null }): string {
  if (p.dateOfBirth) {
    const years = ageFromDob(p.dateOfBirth);
    if (years < 2) {
      const [by, bm, bd] = p.dateOfBirth.split('-').map(Number);
      const [ty, tm, td] = todayInClinic().split('-').map(Number);
      let months = (ty - by) * 12 + (tm - bm);
      if (td < bd) months -= 1;
      months = Math.max(0, months);
      return months === 1 ? '1 month' : `${months} months`;
    }
    return `${years} years`;
  }
  return p.age === null ? '-' : `${p.age} years`;
}

/** "1990-05-17" -> "17 May 1990". */
export const formatBirthDate = (dob: string): string => formatDay(dob).replace(/^[A-Za-z]{3}, /, '');
