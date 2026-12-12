import request from 'supertest';
import { app } from '../src/app';
import { bearer, createStaff } from './helpers';
import { clinicWithStaff, createUnpaidVisit, createVisit, newPatient } from './phase2helpers';

describe('Phase 1B queue controls', () => {
  it('allows reception staff to reorder a waiting token and records the reason', async () => {
    const c = await clinicWithStaff();
    const a = await newPatient(c.reception.token);
    const b = await newPatient(c.reception.token);
    const first = await createVisit(c.reception.token, a.id, c.doctor.id);
    const second = await createVisit(c.reception.token, b.id, c.doctor.id);

    const moved = await request(app).patch(`/api/visits/${second.body.visit.id}/reorder`)
      .set(bearer(c.reception.token)).send({ direction: 'up', reason: 'Patient arrived earlier' });
    expect(moved.status).toBe(200);
    expect(moved.body.visit.tokenNumber).toBe(second.body.visit.tokenNumber);

    const history = await request(app).get(`/api/visits/${second.body.visit.id}/history`).set(bearer(c.admin.token));
    expect(history.body.history).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'reorder', actorRole: 'receptionist', reason: 'Patient arrived earlier' }),
    ]));
    expect(first.body.visit.tokenNumber).not.toBe(second.body.visit.tokenNumber);
  });

  it('records status transitions with the acting staff member and timestamp', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    const visit = await createVisit(c.reception.token, p.id, c.doctor.id);
    await request(app).patch(`/api/visits/${visit.body.visit.id}/status`)
      .set(bearer(c.doctor.token)).send({ status: 'called' }).expect(200);
    const history = await request(app).get(`/api/visits/${visit.body.visit.id}/history`).set(bearer(c.reception.token));
    expect(history.body.history).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'status', actorRole: 'doctor', from: 'waiting', to: 'called', reason: 'Status changed from waiting to called' }),
    ]));
    expect(history.body.history[0].at).toBeTruthy();
  });

  it('restricts queue controls to admin and reception staff', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    const visit = await createVisit(c.reception.token, p.id, c.doctor.id);
    const res = await request(app).patch(`/api/visits/${visit.body.visit.id}/priority`)
      .set(bearer(c.doctor.token)).send({ priority: 'urgent', reason: 'Clinical urgency' });
    expect(res.status).toBe(403);
  });

  it('sets priority with a reason and does not change the printed token number', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    const visit = await createVisit(c.reception.token, p.id, c.doctor.id);
    const changed = await request(app).patch(`/api/visits/${visit.body.visit.id}/priority`)
      .set(bearer(c.admin.token)).send({ priority: 'urgent', reason: 'Needs earlier assessment' });
    expect(changed.status).toBe(200);
    expect(changed.body.visit).toMatchObject({ tokenNumber: visit.body.visit.tokenNumber, priority: 'urgent' });
  });

  it('calls urgent patients before normal patients while keeping their token numbers intact', async () => {
    const c = await clinicWithStaff();
    const normalPatient = await newPatient(c.reception.token);
    const normal = await createVisit(c.reception.token, normalPatient.id, c.doctor.id);
    const urgentPatient = await newPatient(c.reception.token);
    const urgent = await createVisit(c.reception.token, urgentPatient.id, c.doctor.id);
    await request(app).patch(`/api/visits/${urgent.body.visit.id}/priority`)
      .set(bearer(c.reception.token)).send({ priority: 'urgent', reason: 'Needs earlier review' }).expect(200);
    const called = await request(app).post('/api/doctor/call-next').set(bearer(c.doctor.token)).send({});
    expect(called.body.visit.id).toBe(urgent.body.visit.id);
    expect(called.body.visit.tokenNumber).toBe(urgent.body.visit.tokenNumber);
    expect(called.body.visit.tokenNumber).not.toBe(normal.body.visit.tokenNumber);
  });

  it('calls the highest-priority paid patient without allowing priority to bypass payment', async () => {
    const c = await clinicWithStaff();
    const unpaidPatient = await newPatient(c.reception.token);
    const unpaid = await createUnpaidVisit(c.reception.token, unpaidPatient.id, c.doctor.id);
    const paidPatient = await newPatient(c.reception.token);
    const paid = await createVisit(c.reception.token, paidPatient.id, c.doctor.id);
    await request(app).patch(`/api/visits/${unpaid.body.visit.id}/priority`)
      .set(bearer(c.reception.token)).send({ priority: 'emergency', reason: 'Urgent case' }).expect(200);
    const called = await request(app).post('/api/doctor/call-next').set(bearer(c.doctor.token)).send({});
    expect(called.status).toBe(200);
    expect(called.body.visit.id).toBe(paid.body.visit.id);
  });

  it('transfers a waiting token within the same clinic and preserves its tracking ID', async () => {
    const c = await clinicWithStaff();
    const nextDoctor = await createStaff(c.admin.token, 'doctor');
    const p = await newPatient(c.reception.token);
    const visit = await createVisit(c.reception.token, p.id, c.doctor.id);
    const moved = await request(app).patch(`/api/visits/${visit.body.visit.id}/transfer`)
      .set(bearer(c.reception.token)).send({ doctorId: nextDoctor.id, reason: 'Doctor schedule changed' });
    expect(moved.status).toBe(200);
    expect(moved.body.visit.doctor.id).toBe(nextDoctor.id);
    expect(moved.body.visit.trackingId).toBe(visit.body.visit.trackingId);
    expect(moved.body.visit.tokenNumber).toBe(1);
  });

  it('does not allow a transfer to a doctor in another clinic', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    const p = await newPatient(a.reception.token);
    const visit = await createVisit(a.reception.token, p.id, a.doctor.id);
    const moved = await request(app).patch(`/api/visits/${visit.body.visit.id}/transfer`)
      .set(bearer(a.reception.token)).send({ doctorId: b.doctor.id, reason: 'Wrong clinic test' });
    expect(moved.status).toBe(404);
  });

  it('exposes only anonymous token data on the public waiting-room display', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token, { name: 'Private Patient Name' });
    await createVisit(c.reception.token, p.id, c.doctor.id);
    const display = await request(app).get(`/api/public/display/${c.admin.clinicId}`);
    expect(display.status).toBe(200);
    expect(JSON.stringify(display.body)).not.toContain('Private Patient Name');
    expect(JSON.stringify(display.body)).not.toContain(p.body.phone);
    expect(display.body.doctors[0]).toHaveProperty('waiting');
  });
});
