import mongoose from 'mongoose';
import request from 'supertest';
import { app } from '../src/app';
import { AuditLog } from '../src/models/AuditLog';
import { bearer, createStaff, registerClinic } from './helpers';
import { clinicWithStaff, createUnpaidVisit, createVisit, newPatient, setStatus } from './phase2helpers';

const logs = (token: string, query = '') => request(app).get(`/api/audit-logs${query}`).set(bearer(token));

describe('Activity log', () => {
  it('records who registered and edited a patient, with before and after values', async () => {
    const s = await clinicWithStaff();
    const p = await newPatient(s.reception.token, { name: 'Ali Khan', age: 30 });
    await request(app).patch(`/api/patients/${p.id}`).set(bearer(s.reception.token)).send({ age: 31, phone: '03451234567' });

    const res = await logs(s.admin.token, '?entityType=patient');
    expect(res.status).toBe(200);
    const [update, create] = res.body.logs; // newest first
    expect(create).toMatchObject({ action: 'patient.create', entityId: p.id, entityLabel: 'Ali Khan', actorRole: 'receptionist' });
    expect(update.action).toBe('patient.update');
    expect(update.changes).toEqual(
      expect.arrayContaining([
        { field: 'age', from: 30, to: 31 },
        { field: 'phone', from: null, to: 'changed' }, // the number itself is never stored
      ])
    );
    expect(JSON.stringify(res.body)).not.toContain('03451234567');
    expect(JSON.stringify(res.body)).not.toContain('923451234567');
  });

  it('never stores passwords when staff are created or reset', async () => {
    const { token } = await registerClinic();
    const staff = await createStaff(token, 'receptionist');
    await request(app).patch(`/api/users/${staff.id}`).set(bearer(token)).send({ password: 'brand-new-secret-99' });

    const res = await logs(token, '?entityType=user');
    const actions = res.body.logs.map((l: { action: string }) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['user.create', 'user.update']));
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('brand-new-secret-99');
    expect(text).not.toContain('password123');
    expect(text).not.toContain('passwordHash');
    const reset = res.body.logs.find((l: { action: string }) => l.action === 'user.update');
    expect(reset.changes).toContainEqual({ field: 'password', from: null, to: 'reset' });
  });

  it('records doctor fee changes, prescriptions and visit status changes without medical text', async () => {
    const s = await clinicWithStaff();
    await request(app).patch(`/api/billing/doctor-fees/${s.doctor.id}`).set(bearer(s.admin.token)).send({ fee: 800 });
    const patient = await newPatient(s.reception.token);
    const visit = await createVisit(s.reception.token, patient.id, s.doctor.id);
    const visitId = visit.body.visit.id as string;
    await setStatus(s.doctor.token, visitId, 'called');
    await setStatus(s.doctor.token, visitId, 'in_consultation');
    await request(app)
      .put(`/api/prescriptions/visit/${visitId}`)
      .set(bearer(s.doctor.token))
      .send({ items: [{ name: 'SecretMedicineXYZ', dose: '5mg', frequency: '1+0+1', days: 3 }], advice: 'PrivateAdviceXYZ' });

    const res = await logs(s.admin.token);
    const byAction = (a: string) => res.body.logs.filter((l: { action: string }) => l.action === a);
    expect(byAction('doctor.fee_update')[0].changes[0]).toMatchObject({ field: 'fee', to: 800 });
    expect(byAction('visit.status_change').map((l: { changes: { to: string }[] }) => l.changes[0].to).sort()).toEqual(['called', 'in_consultation']);
    expect(byAction('prescription.save')).toHaveLength(1);
    expect(byAction('prescription.save')[0].actorRole).toBe('doctor');
    expect(JSON.stringify(res.body)).not.toContain('SecretMedicineXYZ');
    expect(JSON.stringify(res.body)).not.toContain('PrivateAdviceXYZ');
  });

  it('records a payment with the receipt number and amount', async () => {
    const s = await clinicWithStaff();
    await request(app).patch(`/api/billing/doctor-fees/${s.doctor.id}`).set(bearer(s.admin.token)).send({ fee: 500 });
    const patient = await newPatient(s.reception.token);
    const visit = await createUnpaidVisit(s.reception.token, patient.id, s.doctor.id);
    const pay = await request(app)
      .post('/api/billing')
      .set(bearer(s.reception.token))
      .send({ visitId: visit.body.visit.id, discount: 100, method: 'cash' });
    expect(pay.status).toBe(201);

    const res = await logs(s.admin.token, '?entityType=payment');
    expect(res.body.logs).toHaveLength(1);
    expect(res.body.logs[0].entityLabel).toMatch(/^Receipt #\d+$/);
    expect(res.body.logs[0].changes).toEqual(
      expect.arrayContaining([{ field: 'amount', from: null, to: 400 }, { field: 'discount', from: null, to: 100 }])
    );
  });

  it('records a login and a clinic settings change', async () => {
    const reg = await registerClinic();
    await request(app).post('/api/auth/login').send({ email: reg.email, password: reg.password });
    await request(app).patch('/api/clinic/settings').set(bearer(reg.token)).send({ name: 'New Name Clinic', doctorFee: 900 });
    const res = await logs(reg.token);
    const actions = res.body.logs.map((l: { action: string }) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['auth.login', 'clinic.settings_update']));
    const settings = res.body.logs.find((l: { action: string }) => l.action === 'clinic.settings_update');
    expect(settings.changes).toEqual(expect.arrayContaining([{ field: 'name', from: expect.any(String), to: 'New Name Clinic' }, { field: 'doctorFee', from: expect.any(Number), to: 900 }]));
  });

  it('does not log a failed action', async () => {
    const s = await clinicWithStaff();
    const p = await newPatient(s.reception.token);
    await newPatient(s.reception.token, { phone: p.body.phone }); // duplicate phone -> 409
    const res = await logs(s.admin.token, '?action=patient.create');
    expect(res.body.logs).toHaveLength(1);
  });

  it('is admin-only', async () => {
    const s = await clinicWithStaff();
    expect((await logs(s.reception.token)).status).toBe(403);
    expect((await logs(s.doctor.token)).status).toBe(403);
    expect((await request(app).get('/api/audit-logs')).status).toBe(401);
  });

  it("never shows another clinic's activity", async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    await newPatient(a.reception.token, { name: 'Only In Clinic A' });
    const res = await logs(b.admin.token);
    expect(JSON.stringify(res.body)).not.toContain('Only In Clinic A');
  });

  it('filters by actor, record and date, and pages the results', async () => {
    const s = await clinicWithStaff();
    for (let i = 0; i < 27; i++) await newPatient(s.reception.token);

    const page1 = await logs(s.admin.token, '?entityType=patient');
    expect(page1.body.total).toBe(27);
    expect(page1.body.logs).toHaveLength(25);
    const page2 = await logs(s.admin.token, '?entityType=patient&page=2');
    expect(page2.body.logs).toHaveLength(2);

    const mine = await logs(s.admin.token, `?actorId=${s.reception.id}`);
    expect(mine.body.total).toBeGreaterThanOrEqual(27);
    const none = await logs(s.admin.token, `?actorId=${s.doctor.id}&entityType=patient`);
    expect(none.body.total).toBe(0);

    const one = page1.body.logs[0];
    const byRecord = await logs(s.admin.token, `?entityId=${one.entityId}`);
    expect(byRecord.body.logs.every((l: { entityId: string }) => l.entityId === one.entityId)).toBe(true);

    expect((await logs(s.admin.token, '?from=2000-01-01&to=2000-01-02')).body.total).toBe(0);
    expect((await logs(s.admin.token, '?from=2000-01-01')).body.total).toBeGreaterThan(0);
    expect((await logs(s.admin.token, '?from=not-a-date')).status).toBe(400);
    expect((await logs(s.admin.token, '?action=nonsense')).status).toBe(400);
  });

  it('cannot be edited or deleted', async () => {
    const s = await clinicWithStaff();
    await newPatient(s.reception.token);
    const entry = await AuditLog.findOne();
    expect(entry).not.toBeNull();
    entry!.actorName = 'Hacker';
    await expect(entry!.save()).rejects.toThrow(/cannot be changed or deleted/);
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/cannot be changed or deleted/);
    await expect(AuditLog.updateOne({}, { actorName: 'x' })).rejects.toThrow(/cannot be changed or deleted/);
    expect(await mongoose.connection.collection('auditlogs').countDocuments()).toBeGreaterThan(0);
  });
});
