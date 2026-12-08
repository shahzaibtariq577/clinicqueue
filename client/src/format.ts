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
