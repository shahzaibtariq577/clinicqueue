import { Types } from 'mongoose';
import request from 'supertest';
import { app } from '../src/app';
import { Bill } from '../src/models/Bill';
import { Visit } from '../src/models/Visit';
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

/** Creates a token WITHOUT a payment (what the receptionist does before the patient pays). */
export const createUnpaidVisit = (token: string, patientId: string, doctorId: string) =>
  request(app).post('/api/visits').set(bearer(token)).send({ patientId, doctorId });

let receiptSeq = 900000; // test receipts start high so they never clash with receipt numbers made by the Billing API

/** Records a paid bill for a visit straight in the database (a short cut for tests that are not about billing). */
export async function markPaid(visitId: string, fee = 100) {
  const visit = await Visit.findById(visitId);
  if (!visit) throw new Error('markPaid: visit not found');
  await Bill.create({
    clinicId: visit.clinicId,
    visitId: visit._id,
    date: visit.date,
    receiptNumber: ++receiptSeq,
    fee,
    discount: 0,
    amount: fee,
    method: 'cash',
    collectedBy: new Types.ObjectId(),
  });
}

/**
 * Creates a token AND marks it as paid, because a doctor can only call paid patients.
 * Existing tests use this, so their doctor and queue steps keep working.
 */
export async function createVisit(token: string, patientId: string, doctorId: string) {
  const res = await createUnpaidVisit(token, patientId, doctorId);
  if (res.status === 201) await markPaid(res.body.visit.id as string);
  return res;
}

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
