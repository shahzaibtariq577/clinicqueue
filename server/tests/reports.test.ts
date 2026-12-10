import { Types } from 'mongoose';
import request from 'supertest';
import { app } from '../src/app';
import { Visit } from '../src/models/Visit';
import { todayString } from '../src/utils/date';
import { bearer, createStaff, registerClinic } from './helpers';
import { clinicWithStaff, createVisit, newPatient, setStatus } from './phase2helpers';

const daily = (token: string, query = '') =>
  request(app).get(`/api/reports/daily${query}`).set(bearer(token));

const MIN = 60000;

/** Makes a token and moves it through the given statuses (the doctor does the moving). */
async function visitWith(
  c: Awaited<ReturnType<typeof clinicWithStaff>>,
  steps: string[],
  doctor = c.doctor
) {
  const p = await newPatient(c.reception.token);
  const v = (await createVisit(c.reception.token, p.id, doctor.id)).body.visit;
  for (const s of steps) {
    const who = s === 'cancelled' || s === 'no_show' ? c.reception : doctor;
    await setStatus(who.token, v.id, s);
  }
  return v as { id: string };
}

describe('GET /api/reports/daily', () => {
  it('needs a login, and is open to every role (what each role gets is tested in reportsLimited.test.ts)', async () => {
    const c = await clinicWithStaff();
    expect((await daily(c.admin.token)).status).toBe(200);
    expect((await daily(c.reception.token)).status).toBe(200);
    expect((await daily(c.doctor.token)).status).toBe(200);
    expect((await request(app).get('/api/reports/daily')).status).toBe(401);
  });

  it('is all zeros on a quiet day', async () => {
    const c = await clinicWithStaff();
    const { report } = (await daily(c.admin.token)).body;
    expect(report.date).toBe(todayString());
    expect(report.doctors).toEqual([]);
    expect(report.total).toEqual({
      totalTokens: 0,
      seen: 0,
      noShow: 0,
      cancelled: 0,
      stillOpen: 0,
      avgWaitMinutes: null,
      avgConsultMinutes: null,
    });
  });

  it('counts seen, no-show, cancelled and still-open tokens', async () => {
    const c = await clinicWithStaff();
    await visitWith(c, ['called', 'in_consultation', 'done']);
    await visitWith(c, ['called', 'in_consultation', 'done']);
    await visitWith(c, ['no_show']);
    await visitWith(c, ['cancelled']);
    await visitWith(c, []); // still waiting
    await visitWith(c, ['called']); // called, not started

    const { total } = (await daily(c.admin.token)).body.report;
    expect(total.totalTokens).toBe(6);
    expect(total.seen).toBe(2);
    expect(total.noShow).toBe(1);
    expect(total.cancelled).toBe(1);
    expect(total.stillOpen).toBe(2);
  });

  it('works out average wait and average consultation time in minutes', async () => {
    const c = await clinicWithStaff();
    const a = await visitWith(c, ['called', 'in_consultation', 'done']);
    const b = await visitWith(c, ['called', 'in_consultation', 'done']);
    const created = new Date('2026-01-01T09:00:00Z');
    // A: waited 10 min, consulted 20 min. B: waited 30 min, consulted 10 min.
    // createdAt is protected by Mongoose, so write straight to the collection
    await Visit.collection.updateOne(
      { _id: new Types.ObjectId(a.id) },
      { $set: { createdAt: created, calledAt: new Date(+created + 10 * MIN), startedAt: new Date(+created + 12 * MIN), completedAt: new Date(+created + 32 * MIN) } }
    );
    await Visit.collection.updateOne(
      { _id: new Types.ObjectId(b.id) },
      { $set: { createdAt: created, calledAt: new Date(+created + 30 * MIN), startedAt: new Date(+created + 31 * MIN), completedAt: new Date(+created + 41 * MIN) } }
    );
    const { total } = (await daily(c.admin.token)).body.report;
    expect(total.avgWaitMinutes).toBe(20);
    expect(total.avgConsultMinutes).toBe(15);
  });

  it('gives one row per doctor, sorted by name, and the total adds them up', async () => {
    const c = await clinicWithStaff();
    const second = await createStaff(c.admin.token, 'doctor', { name: 'Aaa Second Doctor' });
    await visitWith(c, ['called', 'in_consultation', 'done']);
    await visitWith(c, ['no_show']);
    await visitWith(c, ['called', 'in_consultation', 'done'], second);

    const { report } = (await daily(c.admin.token)).body;
    expect(report.doctors).toHaveLength(2);
    expect(report.doctors[0].name).toBe('Aaa Second Doctor');
    const byId = Object.fromEntries(report.doctors.map((d: any) => [d.doctorId, d]));
    expect(byId[c.doctor.id].totalTokens).toBe(2);
    expect(byId[c.doctor.id].seen).toBe(1);
    expect(byId[c.doctor.id].noShow).toBe(1);
    expect(byId[second.id].totalTokens).toBe(1);
    expect(byId[second.id].seen).toBe(1);
    expect(report.total.totalTokens).toBe(3);
    expect(report.total.seen).toBe(2);
  });

  it('reports a chosen date and leaves other days out', async () => {
    const c = await clinicWithStaff();
    const old = await visitWith(c, ['called', 'in_consultation', 'done']);
    await Visit.updateOne({ _id: old.id }, { $set: { date: '2026-01-05' } });
    await visitWith(c, ['cancelled']);

    const past = (await daily(c.admin.token, '?date=2026-01-05')).body.report;
    expect(past.date).toBe('2026-01-05');
    expect(past.total.totalTokens).toBe(1);
    expect(past.total.seen).toBe(1);

    const today = (await daily(c.admin.token)).body.report;
    expect(today.total.totalTokens).toBe(1);
    expect(today.total.cancelled).toBe(1);
  });

  it('refuses a bad or impossible date', async () => {
    const c = await clinicWithStaff();
    for (const d of ['today', '2026-1-5', '2026-02-31', '2026-13-01', '05-01-2026']) {
      expect((await daily(c.admin.token, `?date=${d}`)).status).toBe(400);
    }
  });

  it('never shows another clinic\'s numbers', async () => {
    const mine = await clinicWithStaff();
    const other = await clinicWithStaff();
    await visitWith(other, ['called', 'in_consultation', 'done']);
    await visitWith(other, []);
    const { report } = (await daily(mine.admin.token)).body;
    expect(report.total.totalTokens).toBe(0);
    expect(report.doctors).toEqual([]);
    const own = (await daily(other.admin.token)).body.report;
    expect(own.total.totalTokens).toBe(2);
  });

  it('contains no patient names, phones or notes', async () => {
    const c = await clinicWithStaff();
    await visitWith(c, ['called', 'in_consultation', 'done']);
    const text = JSON.stringify((await daily(c.admin.token)).body);
    expect(text).not.toMatch(/patient|phone|notes|trackingId/i);
  });

  it('ignores a clinicId sent in the query', async () => {
    const mine = await clinicWithStaff();
    const other = await clinicWithStaff();
    await visitWith(other, []);
    const other2 = await registerClinic();
    const res = await daily(mine.admin.token, `?clinicId=${other2.clinicId}`);
    expect(res.status).toBe(200);
    expect(res.body.report.total.totalTokens).toBe(0);
  });
});

// Phase 4: From / To date range. A day is the clinic-local "YYYY-MM-DD" string stored on every visit.
describe('GET /api/reports/daily with from / to', () => {
  /** Makes a done visit and moves it to the given clinic day. */
  async function doneOn(c: Awaited<ReturnType<typeof clinicWithStaff>>, day: string) {
    const v = await visitWith(c, ['called', 'in_consultation', 'done']);
    await Visit.updateOne({ _id: v.id }, { $set: { date: day } });
    return v;
  }

  it('adds up every day in the range, both ends included', async () => {
    const c = await clinicWithStaff();
    await doneOn(c, '2026-01-04'); // day before: left out
    await doneOn(c, '2026-01-05'); // first day: counted
    await doneOn(c, '2026-01-07'); // middle: counted
    await doneOn(c, '2026-01-09'); // last day: counted
    await doneOn(c, '2026-01-10'); // day after: left out

    const { report } = (await daily(c.admin.token, '?from=2026-01-05&to=2026-01-09')).body;
    expect(report.from).toBe('2026-01-05');
    expect(report.to).toBe('2026-01-09');
    expect(report.days).toBe(5);
    expect(report.total.totalTokens).toBe(3);
    expect(report.total.seen).toBe(3);
    expect(report.doctors).toHaveLength(1);
    expect(report.doctors[0].totalTokens).toBe(3);
  });

  it('treats from = to as exactly one day', async () => {
    const c = await clinicWithStaff();
    await doneOn(c, '2026-01-05');
    await doneOn(c, '2026-01-06');
    const { report } = (await daily(c.admin.token, '?from=2026-01-05&to=2026-01-05')).body;
    expect(report.days).toBe(1);
    expect(report.total.totalTokens).toBe(1);
  });

  it('uses the single day when only from, or only to, is given', async () => {
    const c = await clinicWithStaff();
    await doneOn(c, '2026-01-05');
    await doneOn(c, '2026-01-06');
    const a = (await daily(c.admin.token, '?from=2026-01-06')).body.report;
    expect([a.from, a.to, a.total.totalTokens]).toEqual(['2026-01-06', '2026-01-06', 1]);
    const b = (await daily(c.admin.token, '?to=2026-01-05')).body.report;
    expect([b.from, b.to, b.total.totalTokens]).toEqual(['2026-01-05', '2026-01-05', 1]);
  });

  it('gives all zeros for a range with no tokens (an empty range is not an error)', async () => {
    const c = await clinicWithStaff();
    await doneOn(c, '2026-03-01');
    const res = await daily(c.admin.token, '?from=2026-01-01&to=2026-01-31');
    expect(res.status).toBe(200);
    expect(res.body.report.total.totalTokens).toBe(0);
    expect(res.body.report.total.avgWaitMinutes).toBeNull();
    expect(res.body.report.doctors).toEqual([]);
    expect(res.body.report.days).toBe(31);
  });

  it('still accepts the old ?date= form, and today when nothing is given', async () => {
    const c = await clinicWithStaff();
    await doneOn(c, '2026-01-05');
    const one = (await daily(c.admin.token, '?date=2026-01-05')).body.report;
    expect([one.date, one.from, one.to, one.days, one.total.totalTokens]).toEqual(['2026-01-05', '2026-01-05', '2026-01-05', 1, 1]);
    const today = (await daily(c.admin.token)).body.report;
    expect([today.from, today.to]).toEqual([todayString(), todayString()]);
  });

  it('handles month, year and leap-day boundaries', async () => {
    const c = await clinicWithStaff();
    await doneOn(c, '2023-12-31');
    await doneOn(c, '2024-01-01');
    await doneOn(c, '2024-02-29'); // leap day
    await doneOn(c, '2024-03-01');
    const year = (await daily(c.admin.token, '?from=2023-12-31&to=2024-01-01')).body.report;
    expect(year.total.totalTokens).toBe(2);
    expect(year.days).toBe(2);
    const feb = (await daily(c.admin.token, '?from=2024-02-28&to=2024-03-01')).body.report;
    expect(feb.total.totalTokens).toBe(2);
    expect(feb.days).toBe(3); // 28, 29 and 1 March
  });

  it('refuses From after To (400)', async () => {
    const c = await clinicWithStaff();
    const res = await daily(c.admin.token, '?from=2026-01-09&to=2026-01-05');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(/on or before/i);
  });

  it('refuses invalid dates in from or to (400)', async () => {
    const c = await clinicWithStaff();
    for (const q of [
      '?from=2026-02-31&to=2026-03-01',
      '?from=2026-01-01&to=2026-13-01',
      '?from=today',
      '?to=1-5-2026',
      '?from=&to=',
    ]) {
      expect((await daily(c.admin.token, q)).status).toBe(400);
    }
  });

  it('refuses mixing date with from / to (400)', async () => {
    const c = await clinicWithStaff();
    expect((await daily(c.admin.token, '?date=2026-01-05&from=2026-01-01&to=2026-01-05')).status).toBe(400);
  });

  it('allows exactly 366 days and refuses more (400)', async () => {
    const c = await clinicWithStaff();
    expect((await daily(c.admin.token, '?from=2024-01-01&to=2024-12-31')).status).toBe(200); // 366 days (leap year)
    expect((await daily(c.admin.token, '?from=2024-01-01&to=2025-01-01')).status).toBe(400); // 367 days
  });

  it('refuses a past range for the receptionist, and never mixes clinics', async () => {
    const mine = await clinicWithStaff();
    const other = await clinicWithStaff();
    await doneOn(other, '2026-01-05');
    expect((await daily(mine.reception.token, '?from=2026-01-01&to=2026-01-31')).status).toBe(403);
    for (const token of [mine.admin.token, mine.doctor.token]) {
      const { report } = (await daily(token, '?from=2026-01-01&to=2026-01-31')).body;
      expect(report.total.totalTokens).toBe(0);
    }
  });
});
