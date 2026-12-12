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


describe('prescription versions and extended medicine details', () => {
  it('retains each previous saved version and stores dosage form, route and quantity', async () => {
    const s = await setup();
    await setStatus(s.doctor.token, s.visitId, 'called');
    await setStatus(s.doctor.token, s.visitId, 'in_consultation');
    const first = { items: [{ name: 'Medicine A', dose: '10 mg', dosageForm: 'Tablet', route: 'Oral', frequency: 'Doctor specified', days: 5, quantity: '10 tablets', instructions: 'Doctor instructions' }], advice: 'First plan' };
    await save(s.doctor.token, s.visitId, first);
    await save(s.doctor.token, s.visitId, { ...rx, advice: 'Second plan' });
    const result = await read(s.doctor.token, s.visitId);
    expect(result.body.prescription.versions).toHaveLength(1);
    expect(result.body.prescription.versions[0].advice).toBe('First plan');
    expect(result.body.prescription.versions[0].items[0]).toMatchObject({ dosageForm: 'Tablet', route: 'Oral', quantity: '10 tablets' });
  });
});


describe('clinic medicine catalogue', () => {
  it('allows doctors to add and reuse catalogue entries but blocks reception staff', async () => {
    const s = await setup();
    const created = await request(app).post('/api/prescriptions/catalogue').set(bearer(s.doctor.token))
      .send({ name: 'Catalogue Medicine', dosageForm: 'Tablet', route: 'Oral' });
    expect(created.status).toBe(201);
    expect(created.body.medicine).toMatchObject({ name: 'Catalogue Medicine', dosageForm: 'Tablet', route: 'Oral' });
    const listed = await request(app).get('/api/prescriptions/catalogue').set(bearer(s.doctor.token));
    expect(listed.body.medicines).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Catalogue Medicine' })]));
    expect((await request(app).get('/api/prescriptions/catalogue').set(bearer(s.reception.token))).status).toBe(403);
  });
});
