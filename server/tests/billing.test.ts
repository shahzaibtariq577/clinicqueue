import request from 'supertest';
import { app } from '../src/app';
import { bearer } from './helpers';
import { clinicWithStaff, createUnpaidVisit, newPatient, setStatus } from './phase2helpers';

const setFee = (token: string, doctorFee: number) =>
  request(app).patch('/api/clinic/settings').set(bearer(token)).send({ doctorFee });
const pay = (token: string, visitId: string, extra: object = {}) =>
  request(app).post('/api/billing').set(bearer(token)).send({ visitId, method: 'cash', ...extra });
const day = (token: string) => request(app).get('/api/billing/today').set(bearer(token));

async function setup(fee = 1000) {
  const staff = await clinicWithStaff();
  await setFee(staff.admin.token, fee);
  const patient = await newPatient(staff.reception.token);
  const visit = await createUnpaidVisit(staff.reception.token, patient.id, staff.doctor.id);
  return { ...staff, visitId: visit.body.visit.id as string };
}

describe('Billing', () => {
  it('collects the fee and adds it to today income', async () => {
    const s = await setup();
    const res = await pay(s.reception.token, s.visitId, { discount: 200 });
    expect(res.status).toBe(201);
    expect(res.body.income).toBe(800);
    expect(res.body.rows[0].bill).toMatchObject({ receiptNumber: 1, fee: 1000, discount: 200, amount: 800 });
  });

  it('needs a login and blocks the doctor', async () => {
    const s = await setup();
    expect((await request(app).get('/api/billing/today')).status).toBe(401);
    expect((await day(s.doctor.token)).status).toBe(403);
    expect((await pay(s.doctor.token, s.visitId)).status).toBe(403);
  });

  it('refuses bad input, no fee, and cancelled visits', async () => {
    const s = await setup();
    expect((await pay(s.admin.token, 'abc')).status).toBe(400);
    expect((await pay(s.admin.token, s.visitId, { method: 'gold' })).status).toBe(400);
    expect((await pay(s.admin.token, s.visitId, { discount: 1001 })).status).toBe(400);
    expect((await pay(s.admin.token, s.visitId, { discount: 1.5 })).status).toBe(400);
    await setStatus(s.reception.token, s.visitId, 'cancelled');
    expect((await pay(s.admin.token, s.visitId)).status).toBe(400);
    const noFee = await setup(0);
    expect((await pay(noFee.admin.token, noFee.visitId)).status).toBe(400);
  });

  it('cannot be paid twice', async () => {
    const s = await setup();
    await pay(s.admin.token, s.visitId);
    expect((await pay(s.admin.token, s.visitId)).status).toBe(409);
    expect((await day(s.admin.token)).body.income).toBe(1000);
  });

  it('keeps clinics apart', async () => {
    const a = await setup();
    const b = await setup();
    expect((await pay(b.admin.token, a.visitId)).status).toBe(404);
    await pay(a.admin.token, a.visitId);
    const other = (await day(b.admin.token)).body;
    expect(other.income).toBe(0);
    expect(other.rows.map((r: { visitId: string }) => r.visitId)).toEqual([b.visitId]);
  });
});
