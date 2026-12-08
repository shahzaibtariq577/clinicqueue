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
