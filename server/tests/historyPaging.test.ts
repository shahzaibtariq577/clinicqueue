import crypto from 'crypto';
import { Types } from 'mongoose';
import request from 'supertest';
import { app } from '../src/app';
import { Visit } from '../src/models/Visit';
import { bearer, createStaff } from './helpers';
import { clinicWithStaff, newPatient } from './phase2helpers';

// Phase 3: GET /api/patients/:id/history is paginated and private between doctors.

type Clinic = Awaited<ReturnType<typeof clinicWithStaff>>;

beforeEach(async () => {
  await Visit.createIndexes();
});

const history = (token: string, patientId: string, query = '') =>
  request(app).get(`/api/patients/${patientId}/history${query}`).set(bearer(token));

/** Saves `count` finished visits straight in the database, one per day (day 1 is the oldest). */
async function finishedVisits(c: Clinic, patientId: string, doctorId: string, count: number, label: string, firstDay = 1) {
  const docs = Array.from({ length: count }, (_, i) => {
    const day = String(firstDay + i).padStart(2, '0');
    const when = new Date(`2026-03-${day}T09:00:00Z`);
    return {
      clinicId: new Types.ObjectId(c.admin.clinicId),
      patientId: new Types.ObjectId(patientId),
      doctorId: new Types.ObjectId(doctorId),
      date: `2026-03-${day}`,
      tokenNumber: 1,
      status: 'done',
      trackingId: crypto.randomBytes(16).toString('base64url'),
      notes: `${label} day ${day}`,
      createdAt: when,
      updatedAt: when,
    };
  });
  await Visit.collection.insertMany(docs);
}

describe('history pagination', () => {
  it('returns 20 per page by default and says how many there are in total', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    await finishedVisits(c, p.id, c.doctor.id, 25, 'mine');

    const res = await history(c.doctor.token, p.id);
    expect(res.status).toBe(200);
    expect(res.body.history).toHaveLength(20);
    expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: 25, totalPages: 2, scope: 'mine' });
    expect(res.body.history[0].notes).toBe('mine day 25'); // newest first
  });

  it('page 2 continues where page 1 stopped, with no repeats', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    await finishedVisits(c, p.id, c.doctor.id, 25, 'mine');

    const first = await history(c.doctor.token, p.id, '?page=1&pageSize=10');
    const second = await history(c.doctor.token, p.id, '?page=2&pageSize=10');
    const third = await history(c.doctor.token, p.id, '?page=3&pageSize=10');
    expect(first.body.history).toHaveLength(10);
    expect(second.body.history).toHaveLength(10);
    expect(third.body.history).toHaveLength(5);
    const ids = [...first.body.history, ...second.body.history, ...third.body.history].map((h: { id: string }) => h.id);
    expect(new Set(ids).size).toBe(25);
    expect(third.body.history[4].notes).toBe('mine day 01'); // the oldest visit is on the last page
  });

  it('a page past the end gives the last page, and an empty patient gives page 1 of 1', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    await finishedVisits(c, p.id, c.doctor.id, 3, 'mine');
    const far = await history(c.doctor.token, p.id, '?page=9');
    expect(far.status).toBe(200);
    expect(far.body.page).toBe(1);
    expect(far.body.history).toHaveLength(3);

    const empty = await newPatient(c.reception.token);
    const none = await history(c.doctor.token, empty.id);
    expect(none.body).toMatchObject({ history: [], page: 1, total: 0, totalPages: 1 });
  });

  it('rejects bad paging values (400)', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    for (const q of ['?page=0', '?page=abc', '?pageSize=0', '?pageSize=500', '?scope=everyone']) {
      expect((await history(c.doctor.token, p.id, q)).status).toBe(400);
    }
  });
});

describe('history privacy between doctors', () => {
  async function setup() {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    const p = await newPatient(c.reception.token);
    await finishedVisits(c, p.id, c.doctor.id, 2, 'first doctor', 1);
    await finishedVisits(c, p.id, doctor2.id, 3, 'second doctor', 10);
    return { c, doctor2, p };
  }

  it('a doctor sees only their own visits by default, and is told how many belong to others', async () => {
    const { c, p } = await setup();
    const res = await history(c.doctor.token, p.id);
    expect(res.body.scope).toBe('mine');
    expect(res.body.total).toBe(2);
    expect(res.body.otherDoctorsVisits).toBe(3);
    expect(JSON.stringify(res.body)).not.toContain('second doctor');
  });

  it('a doctor can ask for the whole clinic; every entry then names its doctor', async () => {
    const { c, doctor2, p } = await setup();
    const res = await history(c.doctor.token, p.id, '?scope=all');
    expect(res.body.scope).toBe('all');
    expect(res.body.total).toBe(5);
    const byDoctor = res.body.history.filter((h: { doctor: { id: string } }) => h.doctor.id === doctor2.id);
    expect(byDoctor).toHaveLength(3);
    expect(byDoctor[0].doctor.name).toBeTruthy();
  });

  it('the second doctor does not see the first doctor\'s notes by default either', async () => {
    const { doctor2, p } = await setup();
    const res = await history(doctor2.token, p.id);
    expect(res.body.total).toBe(3);
    expect(JSON.stringify(res.body)).not.toContain('first doctor');
  });

  it('the admin always sees the whole clinic, even if asking for "mine"', async () => {
    const { c, p } = await setup();
    for (const q of ['', '?scope=mine', '?scope=all']) {
      const res = await history(c.admin.token, p.id, q);
      expect(res.body.total).toBe(5);
      expect(res.body.scope).toBe('all');
    }
  });

  it('still refuses the receptionist (403) and another clinic (404)', async () => {
    const { c, p } = await setup();
    expect((await history(c.reception.token, p.id)).status).toBe(403);
    const other = await clinicWithStaff();
    expect((await history(other.doctor.token, p.id, '?scope=all')).status).toBe(404);
  });
});
