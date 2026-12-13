import request from 'supertest';
import { app } from '../src/app';
import { clinicWithStaff, createVisit, newPatient, setStatus } from './phase2helpers';
import { bearer } from './helpers';

const track = (trackingId: string) => request(app).get(`/api/public/track/${trackingId}`);

async function makeToken(c: Awaited<ReturnType<typeof clinicWithStaff>>) {
  const p = await newPatient(c.reception.token);
  const res = await createVisit(c.reception.token, p.id, c.doctor.id);
  return { visit: res.body.visit, patient: p };
}

describe('GET /api/public/track/:trackingId', () => {
  it('works without logging in and returns only the safe fields', async () => {
    const c = await clinicWithStaff();
    const { visit } = await makeToken(c);

    const res = await track(visit.trackingId);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(
      ['clinicAddress', 'clinicName', 'clinicPhone', 'doctorName', 'estimatedWait', 'lastUpdatedAt', 'nowServing', 'patientsAhead', 'status', 'tokenNumber'].sort()
    );
    expect(res.body.tokenNumber).toBe(1);
    expect(res.body.status).toBe('waiting');
    expect(res.body.patientsAhead).toBe(0);
    expect(res.body.nowServing).toBeNull();
    expect(res.body.clinicName).toMatch(/^Clinic /);
    expect(res.body.doctorName).toMatch(/^doctor /);
  });

  it('never leaks phone, notes, patient names or ids', async () => {
    const c = await clinicWithStaff();
    const { visit, patient } = await makeToken(c);
    const text = JSON.stringify((await track(visit.trackingId)).body);
    expect(text).not.toContain(patient.body.name);
    expect(text).not.toContain('0300');
    expect(text).not.toContain('notes');
    expect(text).not.toContain(visit.id);
    expect(text).not.toContain(c.doctor.id);
  });

  it('returns 404 for an unknown trackingId', async () => {
    expect((await track('A'.repeat(22))).status).toBe(404);
  });

  it('returns 404 for a badly formed trackingId', async () => {
    expect((await track('short')).status).toBe(404);
    expect((await track('x'.repeat(40))).status).toBe(404);
  });

  it('is not cached', async () => {
    const c = await clinicWithStaff();
    const { visit } = await makeToken(c);
    expect((await track(visit.trackingId)).headers['cache-control']).toBe('no-store');
  });
});

describe('patients ahead and now serving', () => {
  it('counts waiting and called patients with a lower token for the same doctor', async () => {
    const c = await clinicWithStaff();
    const v1 = (await makeToken(c)).visit;
    const v2 = (await makeToken(c)).visit;
    const v3 = (await makeToken(c)).visit;

    expect((await track(v1.trackingId)).body.patientsAhead).toBe(0);
    expect((await track(v2.trackingId)).body.patientsAhead).toBe(1);
    expect((await track(v3.trackingId)).body.patientsAhead).toBe(2);

    await setStatus(c.doctor.token, v1.id, 'called'); // still counts as ahead
    expect((await track(v3.trackingId)).body.patientsAhead).toBe(2);

    await setStatus(c.doctor.token, v1.id, 'in_consultation');
    const r3 = (await track(v3.trackingId)).body;
    expect(r3.patientsAhead).toBe(1); // v1 is with the doctor now, not "ahead in the queue"
    expect(r3.nowServing).toBe(1);

    await setStatus(c.doctor.token, v1.id, 'done');
    const r3b = (await track(v3.trackingId)).body;
    expect(r3b.patientsAhead).toBe(1);
    expect(r3b.nowServing).toBeNull();
  });

  it('a cancelled or no-show patient is no longer ahead of anyone', async () => {
    const c = await clinicWithStaff();
    const v1 = (await makeToken(c)).visit;
    const v2 = (await makeToken(c)).visit;
    const v3 = (await makeToken(c)).visit;
    await setStatus(c.reception.token, v1.id, 'cancelled');
    await setStatus(c.reception.token, v2.id, 'no_show');
    expect((await track(v3.trackingId)).body.patientsAhead).toBe(0);
    expect((await track(v1.trackingId)).body.status).toBe('cancelled');
    expect((await track(v1.trackingId)).body.patientsAhead).toBe(0);
  });

  it('only counts the same doctor', async () => {
    const c = await clinicWithStaff();
    const { createStaff } = await import('./helpers');
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    await makeToken(c); // doctor 1, token 1
    const p = await newPatient(c.reception.token);
    const other = (await createVisit(c.reception.token, p.id, doctor2.id)).body.visit;
    expect(other.tokenNumber).toBe(1);
    expect((await track(other.trackingId)).body.patientsAhead).toBe(0);
  });

  it('a patient in another clinic never affects the count', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    await makeToken(b);
    const va = (await makeToken(a)).visit;
    expect((await track(va.trackingId)).body.patientsAhead).toBe(0);
  });

  it('the staff API still hides nothing it did not before (staff list unchanged)', async () => {
    const c = await clinicWithStaff();
    await makeToken(c);
    const res = await request(app).get('/api/visits').set(bearer(c.reception.token));
    expect(res.status).toBe(200);
    expect(res.body.visits).toHaveLength(1);
  });
});