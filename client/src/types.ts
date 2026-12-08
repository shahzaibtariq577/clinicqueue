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
}
