import request from 'supertest';
import { app } from '../src/app';
import { Counter } from '../src/models/Counter';
import { Patient } from '../src/models/Patient';
import { Visit } from '../src/models/Visit';
import { todayString } from '../src/utils/date';
import { bearer, createStaff } from './helpers';
import { clinicWithStaff, createVisit, listVisits, newPatient, setStatus } from './phase2helpers';

// Make sure the unique indexes exist before each test (they protect the token numbers).
beforeEach(async () => {
  await Promise.all([Patient.createIndexes(), Counter.createIndexes(), Visit.createIndexes()]);
});

/** Creates a patient and a token for them. Returns the visit id. */
async function tokenFor(c: Awaited<ReturnType<typeof clinicWithStaff>>) {
  const { id: patientId } = await newPatient(c.reception.token);
  const res = await createVisit(c.reception.token, patientId, c.doctor.id);
  return { visitId: res.body.visit?.id as string, res, patientId };
}

describe('POST /api/visits (create token)', () => {
  it('creates tokens 1, 2, 3 for one doctor, in order', async () => {
    const c = await clinicWithStaff();
    const numbers: number[] = [];
    for (let i = 0; i < 3; i++) {
      const { res } = await tokenFor(c);
      expect(res.status).toBe(201);
      numbers.push(res.body.visit.tokenNumber);
    }
    expect(numbers).toEqual([1, 2, 3]);
  });

  it('gives the visit today\'s date, "waiting" status, patient and doctor names', async () => {
    const c = await clinicWithStaff();
    const { res } = await tokenFor(c);
    expect(res.body.visit).toMatchObject({
      date: todayString(),
      status: 'waiting',
      calledAt: null,
      startedAt: null,
      completedAt: null,
    });
    expect(res.body.visit.patient.name).toBeDefined();
    expect(res.body.visit.doctor.id).toBe(c.doctor.id);
  });

  it('starts again at 1 for a different doctor', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    await tokenFor(c);
    await tokenFor(c);
    const { id: patientId } = await newPatient(c.reception.token);
    const res = await createVisit(c.reception.token, patientId, doctor2.id);
    expect(res.body.visit.tokenNumber).toBe(1);
  });

  it('gives a long, random, unique trackingId to every token', async () => {
    const c = await clinicWithStaff();
    const a = await tokenFor(c);
    const b = await tokenFor(c);
    expect(a.res.body.visit.trackingId.length).toBeGreaterThanOrEqual(16);
    expect(a.res.body.visit.trackingId).not.toBe(b.res.body.visit.trackingId);
  });

  it('gives unique, sequential numbers when 10 tokens are created at the same moment', async () => {
    const c = await clinicWithStaff();
    const patients = await Promise.all(Array.from({ length: 10 }, () => newPatient(c.reception.token)));
    const results = await Promise.all(
      patients.map((p) => createVisit(c.reception.token, p.id, c.doctor.id))
    );
    expect(results.every((r) => r.status === 201)).toBe(true);
    const numbers = results.map((r) => r.body.visit.tokenNumber as number).sort((x, y) => x - y);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('refuses a second active token for the same patient and doctor (409)', async () => {
    const c = await clinicWithStaff();
    const { patientId } = await tokenFor(c);
    const again = await createVisit(c.reception.token, patientId, c.doctor.id);
    expect(again.status).toBe(409);
  });

  it('allows a new token after the first one is finished or cancelled', async () => {
    const c = await clinicWithStaff();
    const { visitId, patientId } = await tokenFor(c);
    await setStatus(c.reception.token, visitId, 'cancelled');
    const again = await createVisit(c.reception.token, patientId, c.doctor.id);
    expect(again.status).toBe(201);
    expect(again.body.visit.tokenNumber).toBe(2);
  });

  it('allows admin and receptionist, refuses doctor (403) and no token (401)', async () => {
    const c = await clinicWithStaff();
    const p1 = await newPatient(c.admin.token);
    const p2 = await newPatient(c.admin.token);
    const p3 = await newPatient(c.admin.token);
    expect((await createVisit(c.admin.token, p1.id, c.doctor.id)).status).toBe(201);
    expect((await createVisit(c.reception.token, p2.id, c.doctor.id)).status).toBe(201);
    expect((await createVisit(c.doctor.token, p3.id, c.doctor.id)).status).toBe(403);
    const anon = await request(app).post('/api/visits').send({ patientId: p3.id, doctorId: c.doctor.id });
    expect(anon.status).toBe(401);
  });

  it('rejects bad ids (400), unknown ids (404) and a user who is not a doctor (404)', async () => {
    const c = await clinicWithStaff();
    const { id: patientId } = await newPatient(c.reception.token);
    expect((await createVisit(c.reception.token, 'abc', c.doctor.id)).status).toBe(400);
    expect((await createVisit(c.reception.token, patientId, 'abc')).status).toBe(400);
    expect((await createVisit(c.reception.token, 'a'.repeat(24), c.doctor.id)).status).toBe(404);
    expect((await createVisit(c.reception.token, patientId, 'a'.repeat(24))).status).toBe(404);
    expect((await createVisit(c.reception.token, patientId, c.reception.id)).status).toBe(404);
  });

  it('refuses a patient or doctor from another clinic (404)', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    const patientA = await newPatient(a.reception.token);
    const patientB = await newPatient(b.reception.token);
    expect((await createVisit(a.reception.token, patientB.id, a.doctor.id)).status).toBe(404);
    expect((await createVisit(a.reception.token, patientA.id, b.doctor.id)).status).toBe(404);
  });

  it('refuses a deactivated doctor (404)', async () => {
    const c = await clinicWithStaff();
    const { id: patientId } = await newPatient(c.reception.token);
    await request(app).delete(`/api/users/${c.doctor.id}`).set(bearer(c.admin.token));
    expect((await createVisit(c.reception.token, patientId, c.doctor.id)).status).toBe(404);
  });
});

describe('GET /api/visits (queue list)', () => {
  it('lists today\'s tokens by token number, and filters by doctor and status', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    const t1 = await tokenFor(c);
    await tokenFor(c);
    const { id: p } = await newPatient(c.reception.token);
    await createVisit(c.reception.token, p, doctor2.id);
    await setStatus(c.reception.token, t1.visitId, 'called');

    const all = await listVisits(c.reception.token);
    expect(all.status).toBe(200);
    expect(all.body.visits).toHaveLength(3);

    const byDoctor = await listVisits(c.reception.token, `?doctorId=${c.doctor.id}`);
    expect(byDoctor.body.visits.map((v: { tokenNumber: number }) => v.tokenNumber)).toEqual([1, 2]);

    const byStatus = await listVisits(c.reception.token, '?status=called');
    expect(byStatus.body.visits).toHaveLength(1);
    expect(byStatus.body.visits[0].id).toBe(t1.visitId);
  });

  it('shows nothing for a day with no tokens, and rejects a bad date or status (400)', async () => {
    const c = await clinicWithStaff();
    await tokenFor(c);
    expect((await listVisits(c.reception.token, '?date=2020-01-01')).body.visits).toHaveLength(0);
    expect((await listVisits(c.reception.token, '?date=yesterday')).status).toBe(400);
    expect((await listVisits(c.reception.token, '?status=flying')).status).toBe(400);
  });

  it('shows a doctor only their own queue, even if they ask for another doctor', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    await tokenFor(c);
    const { id: p } = await newPatient(c.reception.token);
    await createVisit(c.reception.token, p, doctor2.id);

    const mine = await listVisits(c.doctor.token);
    expect(mine.body.visits).toHaveLength(1);
    expect(mine.body.visits[0].doctor.id).toBe(c.doctor.id);

    const sneaky = await listVisits(c.doctor.token, `?doctorId=${doctor2.id}`);
    expect(sneaky.body.visits).toHaveLength(1);
    expect(sneaky.body.visits[0].doctor.id).toBe(c.doctor.id);
  });

  it('hides medical notes from the receptionist but not from doctor and admin', async () => {
    const c = await clinicWithStaff();
    const { visitId } = await tokenFor(c);
    await Visit.updateOne({ _id: visitId }, { notes: 'private note' });

    const reception = await listVisits(c.reception.token);
    expect(reception.body.visits[0]).not.toHaveProperty('notes');
    expect(JSON.stringify(reception.body)).not.toContain('private note');

    expect((await listVisits(c.doctor.token)).body.visits[0].notes).toBe('private note');
    expect((await listVisits(c.admin.token)).body.visits[0].notes).toBe('private note');
  });

  it('never shows clinic A\'s tokens to clinic B', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    await tokenFor(a);
    expect((await listVisits(b.admin.token)).body.visits).toHaveLength(0);
    expect((await listVisits(b.admin.token, `?doctorId=${a.doctor.id}`)).body.visits).toHaveLength(0);
  });

  it('refuses a missing token (401)', async () => {
    expect((await request(app).get('/api/visits')).status).toBe(401);
  });
});

describe('PATCH /api/visits/:id/status', () => {
  it('moves waiting -> called -> in_consultation -> done and sets the timestamps', async () => {
    const c = await clinicWithStaff();
    const { visitId } = await tokenFor(c);

    const called = await setStatus(c.reception.token, visitId, 'called');
    expect(called.status).toBe(200);
    expect(called.body.visit.status).toBe('called');
    expect(called.body.visit.calledAt).not.toBeNull();
    expect(called.body.visit.startedAt).toBeNull();

    const started = await setStatus(c.doctor.token, visitId, 'in_consultation');
    expect(started.body.visit.startedAt).not.toBeNull();
    expect(started.body.visit.completedAt).toBeNull();

    const done = await setStatus(c.doctor.token, visitId, 'done');
    expect(done.body.visit.status).toBe('done');
    expect(done.body.visit.completedAt).not.toBeNull();
  });

  it('rejects steps that skip the flow (409)', async () => {
    const c = await clinicWithStaff();
    const { visitId } = await tokenFor(c);
    expect((await setStatus(c.reception.token, visitId, 'in_consultation')).status).toBe(409);
    expect((await setStatus(c.reception.token, visitId, 'done')).status).toBe(409);
    const v = await Visit.findById(visitId);
    expect(v?.status).toBe('waiting');
  });

  it('never lets a visit go back to waiting (400), or leave a finished state (409)', async () => {
    const c = await clinicWithStaff();
    const { visitId } = await tokenFor(c);
    await setStatus(c.reception.token, visitId, 'called');
    await setStatus(c.reception.token, visitId, 'in_consultation');
    await setStatus(c.reception.token, visitId, 'done');
    expect((await setStatus(c.reception.token, visitId, 'waiting')).status).toBe(400);
    expect((await setStatus(c.reception.token, visitId, 'called')).status).toBe(409);
    expect((await setStatus(c.reception.token, visitId, 'cancelled')).status).toBe(409);
  });

  it('allows cancel and no_show from waiting or called only', async () => {
    const c = await clinicWithStaff();
    const a = await tokenFor(c);
    const b = await tokenFor(c);
    const d = await tokenFor(c);
    expect((await setStatus(c.reception.token, a.visitId, 'cancelled')).status).toBe(200);
    expect((await setStatus(c.reception.token, b.visitId, 'called')).status).toBe(200);
    expect((await setStatus(c.reception.token, b.visitId, 'no_show')).status).toBe(200);
    await setStatus(c.reception.token, d.visitId, 'called');
    await setStatus(c.reception.token, d.visitId, 'in_consultation');
    expect((await setStatus(c.reception.token, d.visitId, 'no_show')).status).toBe(409);
    expect((await setStatus(c.reception.token, d.visitId, 'cancelled')).status).toBe(409);
    expect((await setStatus(c.reception.token, a.visitId, 'called')).status).toBe(409);
  });

  it('allows only one patient in consultation per doctor', async () => {
    const c = await clinicWithStaff();
    const first = await tokenFor(c);
    const second = await tokenFor(c);
    await setStatus(c.doctor.token, first.visitId, 'called');
    await setStatus(c.doctor.token, second.visitId, 'called');
    expect((await setStatus(c.doctor.token, first.visitId, 'in_consultation')).status).toBe(200);
    expect((await setStatus(c.doctor.token, second.visitId, 'in_consultation')).status).toBe(409);
    await setStatus(c.doctor.token, first.visitId, 'done');
    expect((await setStatus(c.doctor.token, second.visitId, 'in_consultation')).status).toBe(200);
  });

  it('keeps that rule even when two "start" requests arrive at the same moment', async () => {
    const c = await clinicWithStaff();
    const first = await tokenFor(c);
    const second = await tokenFor(c);
    await setStatus(c.doctor.token, first.visitId, 'called');
    await setStatus(c.doctor.token, second.visitId, 'called');
    const results = await Promise.all([
      setStatus(c.doctor.token, first.visitId, 'in_consultation'),
      setStatus(c.doctor.token, second.visitId, 'in_consultation'),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await Visit.countDocuments({ status: 'in_consultation' })).toBe(1);
  });

  it('lets two different doctors each have one patient in consultation', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    const a = await tokenFor(c);
    const { id: p } = await newPatient(c.reception.token);
    const b = (await createVisit(c.reception.token, p, doctor2.id)).body.visit.id as string;
    await setStatus(c.admin.token, a.visitId, 'called');
    await setStatus(c.admin.token, b, 'called');
    expect((await setStatus(c.admin.token, a.visitId, 'in_consultation')).status).toBe(200);
    expect((await setStatus(c.admin.token, b, 'in_consultation')).status).toBe(200);
  });

  it('lets a doctor change only their own patients (403 for another doctor\'s)', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    const { visitId } = await tokenFor(c);
    expect((await setStatus(doctor2.token, visitId, 'called')).status).toBe(403);
    expect((await setStatus(doctor2.token, visitId, 'cancelled')).status).toBe(403);
    expect((await setStatus(c.doctor.token, visitId, 'called')).status).toBe(200);
  });

  it('refuses a missing token (401), a bad id (404) and an unknown id (404)', async () => {
    const c = await clinicWithStaff();
    const anon = await request(app).patch('/api/visits/abc/status').send({ status: 'called' });
    expect(anon.status).toBe(401);
    expect((await setStatus(c.reception.token, 'abc', 'called')).status).toBe(404);
    expect((await setStatus(c.reception.token, 'a'.repeat(24), 'called')).status).toBe(404);
  });

  it('never lets clinic B change clinic A\'s token', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    const { visitId } = await tokenFor(a);
    expect((await setStatus(b.admin.token, visitId, 'called')).status).toBe(404);
    expect((await setStatus(b.admin.token, visitId, 'cancelled')).status).toBe(404);
    expect((await Visit.findById(visitId))?.status).toBe('waiting');
  });
});

describe('GET /api/doctors', () => {
  it('lists only active doctors of the same clinic, for admin and receptionist', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    const gone = await createStaff(a.admin.token, 'doctor');
    await request(app).delete(`/api/users/${gone.id}`).set(bearer(a.admin.token));

    const res = await request(app).get('/api/doctors').set(bearer(a.reception.token));
    expect(res.status).toBe(200);
    expect(res.body.doctors.map((d: { id: string }) => d.id)).toEqual([a.doctor.id]);
    expect(JSON.stringify(res.body)).not.toContain(b.doctor.id);
    expect((await request(app).get('/api/doctors').set(bearer(a.admin.token))).status).toBe(200);
  });

  it('refuses a doctor (403) and a missing token (401)', async () => {
    const c = await clinicWithStaff();
    expect((await request(app).get('/api/doctors').set(bearer(c.doctor.token))).status).toBe(403);
    expect((await request(app).get('/api/doctors')).status).toBe(401);
  });
});

