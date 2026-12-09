import crypto from 'crypto';
import { Types } from 'mongoose';
import request from 'supertest';
import { app } from '../src/app';
import { Visit, VisitStatus } from '../src/models/Visit';
import { bearer, createStaff } from './helpers';
import { clinicWithStaff, listVisits, newPatient } from './phase2helpers';

// Phase 5c: the admin looks at ONE past day and sees who was seen, by which doctor, with notes.
// The server already had the endpoints; these tests lock the behaviour 5c depends on.

type Clinic = Awaited<ReturnType<typeof clinicWithStaff>>;

const DAY = '2026-01-05';
const MIN = 60000;

/** Saves a visit on a past day straight in the database (the API only makes tokens for today). */
async function pastVisit(
  c: Clinic,
  opts: {
    status: VisitStatus;
    token: number;
    doctorId?: string;
    patientId?: string;
    date?: string;
    notes?: string;
    waitMin?: number;
    consultMin?: number;
  }
) {
  const patientId = opts.patientId ?? (await newPatient(c.reception.token)).id;
  const created = new Date('2026-01-05T09:00:00Z');
  const calledAt = opts.waitMin !== undefined ? new Date(+created + opts.waitMin * MIN) : undefined;
  const startedAt = calledAt && opts.consultMin !== undefined ? new Date(+calledAt + 1 * MIN) : undefined;
  const completedAt =
    startedAt && opts.consultMin !== undefined ? new Date(+startedAt + opts.consultMin * MIN) : undefined;

  const v = await Visit.collection.insertOne({
    clinicId: new Types.ObjectId(c.admin.clinicId),
    patientId: new Types.ObjectId(patientId),
    doctorId: new Types.ObjectId(opts.doctorId ?? c.doctor.id),
    date: opts.date ?? DAY,
    tokenNumber: opts.token,
    status: opts.status,
    trackingId: crypto.randomBytes(16).toString('base64url'),
    notes: opts.notes ?? '',
    calledAt,
    startedAt,
    completedAt,
    createdAt: created,
    updatedAt: created,
  });
  return { id: String(v.insertedId), patientId };
}

const history = (token: string, patientId: string) =>
  request(app).get(`/api/patients/${patientId}/history`).set(bearer(token));

describe("admin day view: GET /api/visits for a past day", () => {
  it('gives the admin patient, doctor, all times and the notes of a past day', async () => {
    const c = await clinicWithStaff();
    await pastVisit(c, { status: 'done', token: 1, waitMin: 10, consultMin: 15, notes: 'Fever, gave rest' });

    const res = await listVisits(c.admin.token, `?date=${DAY}`);
    expect(res.status).toBe(200);
    expect(res.body.visits).toHaveLength(1);
    const v = res.body.visits[0];
    expect(v.date).toBe(DAY);
    expect(v.status).toBe('done');
    expect(v.patient.name).toEqual(expect.any(String));
    expect(v.patient.phone).toMatch(/^923\d{9}$/);
    expect(v.doctor).toEqual({ id: c.doctor.id, name: expect.any(String) });
    expect(new Date(v.createdAt).toISOString()).toBe('2026-01-05T09:00:00.000Z');
    expect(new Date(v.calledAt).toISOString()).toBe('2026-01-05T09:10:00.000Z');
    expect(new Date(v.startedAt).toISOString()).toBe('2026-01-05T09:11:00.000Z');
    expect(new Date(v.completedAt).toISOString()).toBe('2026-01-05T09:26:00.000Z');
    expect(v.notes).toBe('Fever, gave rest');
  });

  it('gives null times for tokens that never got that far', async () => {
    const c = await clinicWithStaff();
    await pastVisit(c, { status: 'no_show', token: 1 });
    const v = (await listVisits(c.admin.token, `?date=${DAY}`)).body.visits[0];
    expect(v.status).toBe('no_show');
    expect(v.calledAt).toBeNull();
    expect(v.startedAt).toBeNull();
    expect(v.completedAt).toBeNull();
  });

  it('shows the receptionist the same list but never the notes', async () => {
    const c = await clinicWithStaff();
    await pastVisit(c, { status: 'done', token: 1, waitMin: 5, consultMin: 5, notes: 'Private note' });
    const res = await listVisits(c.reception.token, `?date=${DAY}`);
    expect(res.body.visits).toHaveLength(1);
    expect(res.body.visits[0]).not.toHaveProperty('notes');
    expect(JSON.stringify(res.body)).not.toContain('Private note');
  });

  it('filters by doctor, and "patients seen" is doctor + status done', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    await pastVisit(c, { status: 'done', token: 1, waitMin: 5, consultMin: 5 });
    await pastVisit(c, { status: 'no_show', token: 2 });
    await pastVisit(c, { status: 'done', token: 1, doctorId: doctor2.id, waitMin: 5, consultMin: 5 });

    const all = await listVisits(c.admin.token, `?date=${DAY}`);
    expect(all.body.visits).toHaveLength(3);

    const one = await listVisits(c.admin.token, `?date=${DAY}&doctorId=${c.doctor.id}`);
    expect(one.body.visits).toHaveLength(2);
    expect(one.body.visits.every((v: { doctor: { id: string } }) => v.doctor.id === c.doctor.id)).toBe(true);

    const seen = await listVisits(c.admin.token, `?date=${DAY}&doctorId=${c.doctor.id}&status=done`);
    expect(seen.body.visits).toHaveLength(1);
    expect(seen.body.visits[0].status).toBe('done');
  });

  it('only returns the asked day, not the days before or after', async () => {
    const c = await clinicWithStaff();
    await pastVisit(c, { status: 'done', token: 1, date: '2026-01-04' });
    await pastVisit(c, { status: 'done', token: 1, date: DAY });
    await pastVisit(c, { status: 'done', token: 1, date: '2026-01-06' });
    const res = await listVisits(c.admin.token, `?date=${DAY}`);
    expect(res.body.visits).toHaveLength(1);
    expect(res.body.visits[0].date).toBe(DAY);
  });

  it('rejects a day that does not exist (400), but still accepts a real one', async () => {
    const c = await clinicWithStaff();
    expect((await listVisits(c.admin.token, '?date=2026-02-31')).status).toBe(400);
    expect((await listVisits(c.admin.token, '?date=2026-13-01')).status).toBe(400);
    expect((await listVisits(c.admin.token, '?date=2024-02-29')).status).toBe(200); // leap day
  });

  it("never shows another clinic's visits, even with that clinic's doctor id", async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    await pastVisit(a, { status: 'done', token: 1, notes: 'Secret of clinic A' });

    const own = await listVisits(b.admin.token, `?date=${DAY}`);
    expect(own.body.visits).toHaveLength(0);
    const withForeignDoctor = await listVisits(b.admin.token, `?date=${DAY}&doctorId=${a.doctor.id}`);
    expect(withForeignDoctor.body.visits).toHaveLength(0);
    expect(JSON.stringify(withForeignDoctor.body)).not.toContain('Secret of clinic A');
  });

  it('matches the daily report numbers for the same day', async () => {
    const c = await clinicWithStaff();
    await pastVisit(c, { status: 'done', token: 1, waitMin: 10, consultMin: 20 });
    await pastVisit(c, { status: 'done', token: 2, waitMin: 30, consultMin: 10 });
    await pastVisit(c, { status: 'no_show', token: 3 });
    await pastVisit(c, { status: 'cancelled', token: 4 });
    await pastVisit(c, { status: 'waiting', token: 5 });

    const list = (await listVisits(c.admin.token, `?date=${DAY}`)).body.visits as { status: string }[];
    const report = (await request(app).get(`/api/reports/daily?date=${DAY}`).set(bearer(c.admin.token))).body.report;
    const count = (s: string[]) => list.filter((v) => s.includes(v.status)).length;

    expect(list).toHaveLength(report.total.totalTokens);
    expect(count(['done'])).toBe(report.total.seen);
    expect(count(['no_show'])).toBe(report.total.noShow);
    expect(count(['cancelled'])).toBe(report.total.cancelled);
    expect(count(['waiting', 'called', 'in_consultation'])).toBe(report.total.stillOpen);
  });
});

describe("admin day view: GET /api/patients/:id/history", () => {
  it('lets the admin read finished visits from different days and doctors, with notes, newest first', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    const p = await newPatient(c.reception.token);
    await pastVisit(c, { status: 'done', token: 1, patientId: p.id, date: '2026-01-03', notes: 'first visit' });
    await pastVisit(c, {
      status: 'done',
      token: 1,
      patientId: p.id,
      date: '2026-01-05',
      doctorId: doctor2.id,
      notes: 'second visit',
    });

    const res = await history(c.admin.token, p.id);
    expect(res.status).toBe(200);
    expect(res.body.history.map((h: { notes: string }) => h.notes)).toEqual(['second visit', 'first visit']);
    expect(res.body.history[0].doctor.id).toBe(doctor2.id);
    expect(res.body.history[1].doctor.id).toBe(c.doctor.id);
    expect(res.body.history[0].date).toBe('2026-01-05');
  });

  it('leaves out no-shows, cancelled and open tokens of that patient', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    await pastVisit(c, { status: 'no_show', token: 1, patientId: p.id, date: '2026-01-02' });
    await pastVisit(c, { status: 'cancelled', token: 1, patientId: p.id, date: '2026-01-03' });
    await pastVisit(c, { status: 'waiting', token: 1, patientId: p.id, date: '2026-01-04' });
    await pastVisit(c, { status: 'done', token: 1, patientId: p.id, date: '2026-01-05', notes: 'only this' });
    const res = await history(c.admin.token, p.id);
    expect(res.body.history).toHaveLength(1);
    expect(res.body.history[0].notes).toBe('only this');
  });

  it('refuses the receptionist (403) and a missing token (401)', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    expect((await history(c.reception.token, p.id)).status).toBe(403);
    expect((await request(app).get(`/api/patients/${p.id}/history`)).status).toBe(401);
  });

  it("never shows another clinic's patient history (404)", async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    const p = await newPatient(a.reception.token);
    await pastVisit(a, { status: 'done', token: 1, patientId: p.id, notes: 'Secret of clinic A' });
    const res = await history(b.admin.token, p.id);
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain('Secret of clinic A');
  });
});

// Phase 4: the patient list under a report can cover a From / To range.
describe('admin day view: GET /api/visits with from / to', () => {
  it('returns every day of the range (both ends), oldest day first', async () => {
    const c = await clinicWithStaff();
    await pastVisit(c, { status: 'done', token: 1, date: '2026-01-04' }); // before: left out
    await pastVisit(c, { status: 'done', token: 2, date: '2026-01-07' });
    await pastVisit(c, { status: 'done', token: 1, date: '2026-01-05' });
    await pastVisit(c, { status: 'no_show', token: 1, date: '2026-01-09' });
    await pastVisit(c, { status: 'done', token: 1, date: '2026-01-10' }); // after: left out

    const res = await listVisits(c.admin.token, '?from=2026-01-05&to=2026-01-09');
    expect(res.status).toBe(200);
    expect(res.body.visits.map((v: any) => v.date)).toEqual(['2026-01-05', '2026-01-07', '2026-01-09']);
  });

  it('still filters by doctor inside a range', async () => {
    const c = await clinicWithStaff();
    const second = await createStaff(c.admin.token, 'doctor');
    await pastVisit(c, { status: 'done', token: 1, date: '2026-01-05' });
    await pastVisit(c, { status: 'done', token: 1, date: '2026-01-06', doctorId: second.id });
    const res = await listVisits(c.admin.token, `?from=2026-01-05&to=2026-01-06&doctorId=${second.id}`);
    expect(res.body.visits).toHaveLength(1);
    expect(res.body.visits[0].doctor.id).toBe(second.id);
  });

  it('gives an empty list (not an error) when nothing happened in the range', async () => {
    const c = await clinicWithStaff();
    const res = await listVisits(c.admin.token, '?from=2026-01-01&to=2026-01-31');
    expect(res.status).toBe(200);
    expect(res.body.visits).toEqual([]);
  });

  it('refuses From after To, bad dates, date mixed with a range, and ranges over 31 days (400)', async () => {
    const c = await clinicWithStaff();
    for (const q of [
      '?from=2026-01-09&to=2026-01-05',
      '?from=2026-02-31&to=2026-03-01',
      '?from=2026-01-01&to=nope',
      '?date=2026-01-05&from=2026-01-01&to=2026-01-05',
      '?from=2026-01-01&to=2026-02-01', // 32 days
    ]) {
      expect((await listVisits(c.admin.token, q)).status).toBe(400);
    }
    expect((await listVisits(c.admin.token, '?from=2026-01-01&to=2026-01-31')).status).toBe(200); // exactly 31 days
  });

  it('keeps notes away from the receptionist and the other clinic out', async () => {
    const c = await clinicWithStaff();
    const other = await clinicWithStaff();
    await pastVisit(c, { status: 'done', token: 1, date: '2026-01-05', notes: 'secret note' });
    await pastVisit(other, { status: 'done', token: 1, date: '2026-01-05' });
    const asReception = await listVisits(c.reception.token, '?from=2026-01-05&to=2026-01-06');
    expect(asReception.body.visits).toHaveLength(1);
    expect(JSON.stringify(asReception.body)).not.toContain('secret note');
    const asAdmin = await listVisits(c.admin.token, '?from=2026-01-05&to=2026-01-06');
    expect(asAdmin.body.visits).toHaveLength(1);
  });
});
