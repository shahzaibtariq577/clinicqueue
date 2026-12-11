// The shapes of the data that the backend sends us.

export type Gender = 'male' | 'female' | 'other';

export interface Patient {
  id: string;
  name: string;
  phone: string;
  age: number | null;
  gender: Gender | null;
  createdAt: string;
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
  patient: { id: string; name: string; phone: string } | null;
  doctor: { id: string; name: string } | null;
}

export type VisitStatus = 'waiting' | 'called' | 'in_consultation' | 'done' | 'no_show' | 'cancelled';

export interface Visit {
  id: string;
  date: string;
  tokenNumber: number;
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
}
