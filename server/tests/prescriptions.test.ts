import request from 'supertest';
import { app } from '../src/app';
import { bearer } from './helpers';
import { clinicWithStaff, createVisit, newPatient, setStatus } from './phase2helpers';

const save = (token: string, visitId: string, body: object) =>
  request(app).put(`/api/prescriptions/visit/${visitId}`).set(bearer(token)).send(body);
const read = (token: string, visitId: string) =>
  request(app).get(`/api/prescriptions/visit/${visitId}`).set(bearer(token));
const rx = { items: [{ name: 'Paracetamol', dose: '500mg', frequency: '1+1+1', days: 3 }], advice: 'Rest' };

async function setup() {
  const staff = await clinicWithStaff();
  const patient = await newPatient(staff.reception.token);
  const visit = await createVisit(staff.reception.token, patient.id, staff.doctor.id);
  const visitId = visit.body.visit.id as string;
  return { ...staff, visitId };
}

describe('Prescriptions', () => {
  it('doctor saves, edits and reads a prescription', async () => {
    const s = await setup();
    await setStatus(s.doctor.token, s.visitId, 'called');
    await setStatus(s.doctor.token, s.visitId, 'in_consultation');
    const res = await save(s.doctor.token, s.visitId, rx);
    expect(res.status).toBe(200);
    expect(res.body.prescription.items[0]).toMatchObject({ name: 'Paracetamol', days: 3 });
    await save(s.doctor.token, s.visitId, { ...rx, advice: 'Drink water' });
    const got = await read(s.admin.token, s.visitId);
    expect(got.body.prescription.advice).toBe('Drink water');
  });

  it('needs a started consultation and valid input', async () => {
    const s = await setup();
    expect((await save(s.doctor.token, s.visitId, rx)).status).toBe(409);
    await setStatus(s.doctor.token, s.visitId, 'called');
    await setStatus(s.doctor.token, s.visitId, 'in_consultation');
    expect((await save(s.doctor.token, s.visitId, { items: [], advice: '' })).status).toBe(400);
    expect((await save(s.doctor.token, s.visitId, { items: [{ name: '' }] })).status).toBe(400);
  });

  it('blocks the receptionist, other doctors and other clinics', async () => {
    const s = await setup();
    await setStatus(s.doctor.token, s.visitId, 'called');
    await setStatus(s.doctor.token, s.visitId, 'in_consultation');
    await save(s.doctor.token, s.visitId, rx);
    expect((await read(s.reception.token, s.visitId)).status).toBe(403);
    expect((await save(s.admin.token, s.visitId, rx)).status).toBe(403);
    const other = await setup();
    expect((await read(other.admin.token, s.visitId)).status).toBe(404);
    expect((await read(other.doctor.token, s.visitId)).status).toBe(404);
    expect((await request(app).get(`/api/prescriptions/visit/${s.visitId}`)).status).toBe(401);
  });
});
