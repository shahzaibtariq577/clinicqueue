import request from 'supertest';
import { app } from '../src/app';
import { bearer } from './helpers';

let n = 0;

/** Creates a patient with a unique phone number. */
export async function newPatient(token: string, overrides: Record<string, unknown> = {}) {
  n++;
  const body = {
    name: `Patient ${n}`,
    phone: `0300${String(1000000 + n)}`,
    age: 30,
    gender: 'male',
    ...overrides,
  };
  const res = await request(app).post('/api/patients').set(bearer(token)).send(body);
  return { res, id: res.body.patient?.id as string, body };
}

export const createVisit = (token: string, patientId: string, doctorId: string) =>
  request(app).post('/api/visits').set(bearer(token)).send({ patientId, doctorId });

export const setStatus = (token: string, visitId: string, status: string) =>
  request(app).patch(`/api/visits/${visitId}/status`).set(bearer(token)).send({ status });

export const listVisits = (token: string, query = '') =>
  request(app).get(`/api/visits${query}`).set(bearer(token));

/** One clinic with an admin, a receptionist and a doctor. */
export async function clinicWithStaff() {
  const { registerClinic, createStaff } = await import('./helpers');
  const admin = await registerClinic();
  const reception = await createStaff(admin.token, 'receptionist');
  const doctor = await createStaff(admin.token, 'doctor');
  return { admin, reception, doctor };
}
