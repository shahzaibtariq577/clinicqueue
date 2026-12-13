// Shared helpers for the clinic's settings: working hours defaults and the public shape sent to the client.

export const WEEK_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type WeekDay = (typeof WEEK_DAYS)[number];

export interface WorkingDay {
  day: WeekDay;
  isOpen: boolean;
  open: string; // "HH:MM", 24-hour, clinic time
  close: string; // "HH:MM", must be after `open` when the clinic is open that day
}

/** Used until the admin saves their own hours: Monday to Saturday 09:00-17:00, Sunday closed. */
export const DEFAULT_WORKING_HOURS: WorkingDay[] = WEEK_DAYS.map((day) => ({
  day,
  isOpen: day !== 'sun',
  open: '09:00',
  close: '17:00',
}));

export const DEFAULT_CONSULT_MINUTES = 10;
export const DEFAULT_DOCTOR_FEE = 0;

interface ClinicSource {
  _id: { toString(): string };
  name: string;
  phone: string;
  address: string;
  settings?: {
    defaultConsultMinutes?: number | null;
    doctorFee?: number | null;
    workingHours?: { day: string; isOpen: boolean; open: string; close: string }[] | null;
    logoUrl?: string | null; currency?: string | null; timezone?: string | null; appointmentLeadDays?: number | null; receiptFooter?: string | null; prescriptionFooter?: string | null;
    notifications?: { appointmentReminders?: boolean | null; paymentAlerts?: boolean | null; queueUpdates?: boolean | null; whatsappAppointments?: boolean | null; whatsappReminders?: boolean | null; whatsappFollowUps?: boolean | null; whatsappQueueUpdates?: boolean | null; whatsappTemplates?: Record<string, string | null | undefined> | null } | null;
  } | null;
}

/** The only shape of a clinic that is sent to the client by /auth/me and /clinic/settings. */
export function toPublicClinic(c: ClinicSource) {
  const saved = c.settings?.workingHours;
  const workingHours: WorkingDay[] =
    saved && saved.length === WEEK_DAYS.length
      ? saved.map((d) => ({ day: d.day as WeekDay, isOpen: d.isOpen, open: d.open, close: d.close }))
      : DEFAULT_WORKING_HOURS.map((d) => ({ ...d }));

  return {
    id: c._id.toString(),
    name: c.name,
    phone: c.phone,
    address: c.address,
    settings: {
      defaultConsultMinutes: c.settings?.defaultConsultMinutes ?? DEFAULT_CONSULT_MINUTES,
      doctorFee: c.settings?.doctorFee ?? DEFAULT_DOCTOR_FEE,
      workingHours,
      logoUrl: c.settings?.logoUrl ?? '',
      currency: c.settings?.currency ?? 'PKR',
      timezone: c.settings?.timezone ?? 'Asia/Karachi',
      appointmentLeadDays: c.settings?.appointmentLeadDays ?? 90,
      receiptFooter: c.settings?.receiptFooter ?? '',
      prescriptionFooter: c.settings?.prescriptionFooter ?? '',
      notifications: { appointmentReminders: c.settings?.notifications?.appointmentReminders ?? true, paymentAlerts: c.settings?.notifications?.paymentAlerts ?? true, queueUpdates: c.settings?.notifications?.queueUpdates ?? true, whatsappAppointments: c.settings?.notifications?.whatsappAppointments ?? true, whatsappReminders: c.settings?.notifications?.whatsappReminders ?? true, whatsappFollowUps: c.settings?.notifications?.whatsappFollowUps ?? true, whatsappQueueUpdates: c.settings?.notifications?.whatsappQueueUpdates ?? true, whatsappTemplates: c.settings?.notifications?.whatsappTemplates ?? {} },
    },
  };
}