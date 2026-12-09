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
