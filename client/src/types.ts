// The shapes of the data that the backend sends us.

export type Gender = 'male' | 'female' | 'other';

export interface EmergencyContact {
  name: string;
  phone: string;
  relation: string | null;
}

export interface Patient {
  id: string;
  name: string;
  phone: string;
  /** Worked out by the server from the date of birth when there is one. */
  age: number | null;
  /** "YYYY-MM-DD" or null (older patients have none). */
  dateOfBirth?: string | null;
  gender: Gender | null;
  createdAt: string;
  /** Only sent to admin and receptionist (never to the doctor). */
  address?: string | null;
  emergencyContact?: EmergencyContact | null;
}

/** The list answer of GET /patients. */
export interface PatientListResponse {
  patients: Patient[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// ---- Patient profile (GET /patients/:id/profile, /visits, /prescriptions, /payments) ----
export interface ProfileSummary {
  totalVisits: number;
  completedVisits: number;
  missedVisits: number;
  firstVisitDate: string | null;
  lastVisitDate: string | null;
  nextAppointment: { date: string; time: string } | null;
  paymentsCount: number;
  totalPaid: number;
  /** null for the receptionist (medical data is admin only). */
  prescriptionsCount: number | null;
}

export interface PatientProfile {
  patient: Patient;
  summary: ProfileSummary;
  possibleDuplicates: { id: string; name: string; createdAt: string }[];
}

export interface ProfileVisit {
  id: string;
  date: string;
  tokenNumber: number;
  status: VisitStatus;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  doctor: { id: string; name: string };
  bill: { receiptNumber: number; receipt: string; amount: number } | null;
  /** Admin only. */
  hasPrescription?: boolean;
  /** Admin only (medical text). */
  notes?: string;
  consultation?: ConsultationRecord | null;
}

export interface ProfilePrescription {
  id: string;
  visitId: string;
  date: string;
  tokenNumber: number | null;
  doctor: { id: string; name: string };
  items: { name: string; dose: string; frequency: string; days: number | null; instructions: string }[];
  advice: string;
  updatedAt: string;
}

export interface ProfilePayment {
  receiptNumber: number;
  receipt: string;
  visitId: string;
  visitDate: string;
  paidAt: string;
  tokenNumber: number | null;
  doctorName: string;
  fee: number;
  discount: number;
  amount: number;
  method: string;
  methodLabel: string;
}

export interface PageInfo {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface DuplicateGroup {
  phone: string;
  patients: { id: string; name: string; age: number | null; gender: Gender | null; createdAt: string }[];
}

export interface Doctor {
  id: string;
  name: string;
  speciality: string | null;
}

export type AppointmentStatus = 'booked' | 'converted' | 'cancelled';

// One booking from GET /appointments (admin and receptionist only).
export interface Appointment {
  id: string;
  date: string; // "YYYY-MM-DD" (clinic time)
  time: string; // "HH:MM" or ""
  note: string;
  status: AppointmentStatus;
  visitId: string | null;
  /** The queue token number, once the patient is checked in. */
  tokenNumber: number | null;
  reschedules?: { fromDate: string; fromTime: string; toDate: string; toTime: string; reason: string; at: string }[];
  patient: { id: string; name: string; phone: string } | null;
  doctor: { id: string; name: string } | null;
}

export type VisitStatus = 'waiting' | 'called' | 'in_consultation' | 'done' | 'no_show' | 'cancelled';

export interface ConsultationRecord {
  symptoms: string[];
  clinicalHistory: string;
  diagnosis: string[];
  examinationNotes: string;
  treatmentPlan: string;
  followUpDate: string | null;
  followUpInstructions: string;
  vitals: { bloodPressure: string; temperature: string; pulse: string; oxygenSaturation: string; height: string; weight: string };
  updatedAt?: string;
}

export interface Visit {
  id: string;
  date: string;
  tokenNumber: number;
  queueOrder?: number;
  priority?: 'normal' | 'urgent' | 'emergency';
  status: VisitStatus;
  trackingId: string;
  createdAt: string;
  calledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  patient: { id: string; name: string; phone: string; age: number | null; gender: Gender | null } | null;
  doctor: { id: string; name: string } | null;
  /** Only sent to doctors (never to the receptionist). */
  notes?: string;
  consultation?: ConsultationRecord | null;
}

// One finished visit from GET /patients/:id/history (doctor and admin only).
export interface HistoryEntry {
  id: string;
  date: string; // "YYYY-MM-DD" (clinic time)
  tokenNumber: number;
  startedAt: string | null;
  completedAt: string | null;
  doctor: { id: string; name: string };
  notes: string;
  consultation?: ConsultationRecord | null;
  prescription?: { items: { name: string; dose: string; dosageForm: string; route: string; frequency: string; days: number | null; quantity: string; instructions: string }[]; advice: string } | null;
}

export interface HistoryResponse {
  history: HistoryEntry[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** "mine" = only the logged-in doctor's visits. "all" = every doctor in the clinic. */
  scope: 'mine' | 'all';
  /** For a doctor: how many finished visits belong to other doctors (a number only, no notes). */
  otherDoctorsVisits: number;
}

// Clinic settings from GET /clinic/settings (the same shape is inside GET /auth/me).
export type WeekDay = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface WorkingDay {
  day: WeekDay;
  isOpen: boolean;
  open: string; // "HH:MM", 24-hour
  close: string; // "HH:MM"
}

export interface ClinicSettings {
  defaultConsultMinutes: number;
  doctorFee: number; // whole rupees
  workingHours: WorkingDay[]; // always 7 days, Monday first
  logoUrl: string; currency: 'PKR' | 'USD' | 'EUR' | 'GBP'; timezone: string; appointmentLeadDays: number;
  receiptFooter: string; prescriptionFooter: string;
  notifications: { appointmentReminders: boolean; paymentAlerts: boolean; queueUpdates: boolean; whatsappAppointments: boolean; whatsappReminders: boolean; whatsappFollowUps: boolean; whatsappQueueUpdates: boolean; whatsappTemplates: Partial<Record<'appointmentConfirmation' | 'appointmentReminder' | 'appointmentRescheduled' | 'appointmentCancelled' | 'followUp' | 'tokenUpdate', string>> };
}
