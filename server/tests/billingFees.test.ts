import request from 'supertest';
import { app } from '../src/app';
import { Bill } from '../src/models/Bill';
import { bearer, createStaff, registerClinic } from './helpers';
import { clinicWithStaff, createUnpaidVisit, newPatient } from './phase2helpers';

const addDoctor = (token: string, body: Record<string, unknown>) =>
  request(app).post('/api/users').set(bearer(token)).send({ role: 'doctor', password: 'password123', ...body });
const changeFee = (token: string, id: string, fee: unknown) =>
  request(app).patch(`/api/users/${id}`).set(bearer(token)).send({ fee });
const pay = (token: string, visitId: string, extra: object = {}) =>
  request(app).post('/api/billing').set(bearer(token)).send({ visitId, method: 'cash', ...extra });

let n = 0;
const uniqueEmail = () => `fee-doc-${Date.now()}-${++n}@example.com`;

describe('Doctor consultation fee', () => {
  it('1. admin creates a doctor with a fee and the staff list shows it', async () => {
    const admin = await registerClinic();
    const res = await addDoctor(admin.token, { name: 'Dr Ahmed', email: uniqueEmail(), fee: 1500 });
    expect(res.status).toBe(201);
    expect(res.body.user.fee).toBe(1500);

    const list = await request(app).get('/api/users').set(bearer(admin.token));
    const doctor = list.body.users.find((u: { id: string }) => u.id === res.body.user.id);
    expect(doctor.fee).toBe(1500);
  });

  it('1b. refuses a fee that is zero, negative, a decimal or not a number', async () => {
    const admin = await registerClinic();
    for (const fee of [0, -100, 1.5, 'abc', 2_000_000]) {
      const res = await addDoctor(admin.token, { name: 'Dr Bad', email: uniqueEmail(), fee });
      expect(res.status).toBe(400);
    }
    const ok = await addDoctor(admin.token, { name: 'Dr Ok', email: uniqueEmail(), fee: 1000 });
    for (const fee of [0, -1, 2.5]) expect((await changeFee(admin.token, ok.body.user.id, fee)).status).toBe(400);
  });

  it('2. admin can change a fee', async () => {
    const admin = await registerClinic();
    const doc = await addDoctor(admin.token, { name: 'Dr Naveed', email: uniqueEmail(), fee: 1600 });
    const res = await changeFee(admin.token, doc.body.user.id, 1900);
    expect(res.status).toBe(200);
    expect(res.body.user.fee).toBe(1900);
  });

  it('3. receptionist and doctor cannot set or change fees (checked on the server)', async () => {
    const s = await clinicWithStaff();
    expect((await changeFee(s.reception.token, s.doctor.id, 5000)).status).toBe(403);
    expect((await changeFee(s.doctor.token, s.doctor.id, 5000)).status).toBe(403);
    expect(
      (await addDoctor(s.reception.token, { name: 'Dr Sneaky', email: uniqueEmail(), fee: 1 })).status
    ).toBe(403);
    // the older fee endpoint is protected as well
    const old = await request(app).patch(`/api/billing/doctor-fees/${s.doctor.id}`).set(bearer(s.reception.token)).send({ fee: 5000 });
    expect(old.status).toBe(403);
    // and nothing changed
    const list = await request(app).get('/api/users').set(bearer(s.admin.token));
    expect(list.body.users.find((u: { id: string }) => u.id === s.doctor.id).fee).toBeNull();
  });

  it('refuses a fee on a receptionist account and keeps clinics apart', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    expect((await changeFee(a.admin.token, a.reception.id, 1000)).status).toBe(400);
    // admin of clinic B cannot touch a doctor of clinic A
    expect((await changeFee(b.admin.token, a.doctor.id, 1000)).status).toBe(404);
  });

  it('4. old receipts keep the old fee after the admin changes it', async () => {
    const s = await clinicWithStaff();
    await changeFee(s.admin.token, s.doctor.id, 1500);

    const p1 = await newPatient(s.reception.token);
    const v1 = await createUnpaidVisit(s.reception.token, p1.id, s.doctor.id);
    expect((await pay(s.reception.token, v1.body.visit.id)).status).toBe(201);

    await changeFee(s.admin.token, s.doctor.id, 1800);

    const p2 = await newPatient(s.reception.token);
    const v2 = await createUnpaidVisit(s.reception.token, p2.id, s.doctor.id);
    expect((await pay(s.reception.token, v2.body.visit.id)).status).toBe(201);

    const first = await request(app).get('/api/billing/receipts/1').set(bearer(s.reception.token));
    const second = await request(app).get('/api/billing/receipts/2').set(bearer(s.reception.token));
    expect(first.body.fee).toBe(1500);
    expect(second.body.fee).toBe(1800);

    // the saved bill itself is unchanged too
    const saved = await Bill.find({ clinicId: s.admin.clinicId }).sort({ receiptNumber: 1 });
    expect(saved.map((b) => b.fee)).toEqual([1500, 1800]);

    const table = await request(app).get('/api/billing/payments?range=today').set(bearer(s.admin.token));
    const fees = table.body.rows.map((r: { fee: number }) => r.fee).sort();
    expect(fees).toEqual([1500, 1800]);
  });

  it('keeps a createStaff doctor working without a fee (uses the clinic default)', async () => {
    const admin = await registerClinic();
    const doc = await createStaff(admin.token, 'doctor');
    const list = await request(app).get('/api/users').set(bearer(admin.token));
    expect(list.body.users.find((u: { id: string }) => u.id === doc.id).fee).toBeNull();
  });
});
