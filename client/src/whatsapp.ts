import { isWhatsAppPhone, whatsappLink } from './format';

export type WhatsAppTemplateKey = 'appointmentConfirmation' | 'appointmentReminder' | 'appointmentRescheduled' | 'appointmentCancelled' | 'followUp' | 'tokenUpdate';
export function clinicWhatsAppUrl(phone: string, template: string | undefined, fallback: string, values: Record<string, string>): string | null {
  if (!isWhatsAppPhone(phone)) return null;
  let message = (template?.trim() || fallback);
  for (const [key, value] of Object.entries(values)) message = message.replaceAll(`{${key}}`, value);
  return whatsappLink(phone, message);
}
