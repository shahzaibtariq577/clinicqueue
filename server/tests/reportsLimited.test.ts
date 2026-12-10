import request from 'supertest';
import { app } from '../src/app';
import { Visit } from '../src/models/Visit';
import { addDays, todayString } from '../src/utils/date';
import { bearer, createStaff } from './helpers';
import { clinicWithStaff, createVisit, newPatient, setStatus } from './phase2helpers';

const daily = (token: string, query = '') =>
  request(app).get(`/api/reports/daily${query}`).set(bearer(token));
const trend = (token: string) => request(app).get('/api/reports/trend').set(bearer(token));

type Clinic = Awaited<ReturnType<typeof clinicWithStaff>>;
type Doctor = Clinic['doctor'];

/** Makes a token for this doctor. `finish` moves it to "done". `date` moves it to another day. */
async function visitFor(c: Clinic, doctor: Doctor, opts: { finish?: boolean; date?: string } = {}) {
  const p = await newPatient(c.reception.token);
  const v = (await createVisit(c.reception.token, p.id, doctor.id)).body.visit;
  if (opts.finish) {
    for (const s of ['called', 'in_consultation', 'done']) await setStatus(doctor.token, v.id, s);
  }
  if (opts.date) await Visit.updateOne({ _id: v.id }, { $set: { date: opts.date } });
  return v as { id: string };
}

const today = () => todayString();
const yesterday = () => addDays(todayString(), -1);
const tomorrow = () => addDays(todayString(), 1);

describe('GET /api/reports/daily: receptionist (today only)', () => {
  it('needs a login', async () => {
    expect((await request(app).get('/api/reports/daily')).status).toBe(401);
  });

  it("gets today's numbers for all doctors", async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    await visitFor(c, c.doctor, { finish: true });
    await visitFor(c, doctor2);
    const res = await daily(c.reception.token);
    expect(res.status).toBe(200);
    const { report } = res.body;
    expect(report.from).toBe(today());
    expect(report.to).toBe(today());
    expect(report.total.totalTokens).toBe(2);
    expect(report.total.seen).toBe(1);
    expect(report.doctors).toHaveLength(2);
  });

  it.each([
    ['nothing', () => ''],
    ['date = today', () => `?date=${today()}`],
    ['from = to = today', () => `?from=${today()}&to=${today()}`],
    ['only from = today', () => `?from=${today()}`],
    ['only to = today', () => `?to=${today()}`],
  ])('allows %s', async (_name, query) => {
    const c = await clinicWithStaff();
    expect((await daily(c.reception.token, query())).status).toBe(200);
  });

  it.each([
    ['yesterday', () => `?date=${yesterday()}`],
    ['tomorrow', () => `?date=${tomorrow()}`],
    ['a range that ends today', () => `?from=${yesterday()}&to=${today()}`],
    ['a range that starts today', () => `?from=${today()}&to=${tomorrow()}`],
    ['only from = yesterday', () => `?from=${yesterday()}`],
    ['only to = yesterday', () => `?to=${yesterday()}`],
    ['an old range', () => '?from=2026-01-01&to=2026-01-31'],
  ])('refuses %s with 403 and sends no report', async (_name, query) => {
    const c = await clinicWithStaff();
    await visitFor(c, c.doctor, { date: yesterday() });
    const res = await daily(c.reception.token, query());
    expect(res.status).toBe(403);
    expect(res.body.report).toBeUndefined();
  });

  it('still answers a bad date with 400', async () => {
    const c = await clinicWithStaff();
    expect((await daily(c.reception.token, '?date=2026-02-31')).status).toBe(400);
    expect((await daily(c.reception.token, '?date=abc')).status).toBe(400);
    expect((await daily(c.reception.token, `?from=${today()}&to=2020-01-01`)).status).toBe(400);
  });

  it("does not count other days' tokens", async () => {
    const c = await clinicWithStaff();
    await visitFor(c, c.doctor, { finish: true, date: yesterday() });
    await visitFor(c, c.doctor);
    const { report } = (await daily(c.reception.token)).body;
    expect(report.total.totalTokens).toBe(1);
    expect(report.total.seen).toBe(0);
  });

  it("never shows another clinic's numbers", async () => {
    const mine = await clinicWithStaff();
    const other = await clinicWithStaff();
    await visitFor(other, other.doctor, { finish: true });
    await visitFor(mine, mine.doctor);
    const { report } = (await daily(mine.reception.token)).body;
    expect(report.total.totalTokens).toBe(1);
    expect(report.total.seen).toBe(0);
  });

  it('ignores a clinicId sent in the query', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    await visitFor(b, b.doctor);
    const res = await daily(a.reception.token, `?clinicId=${b.admin.clinicId}`);
    expect(res.status).toBe(200);
    expect(res.body.report.total.totalTokens).toBe(0);
  });

  it('cannot open the chart data (admin only)', async () => {
    const c = await clinicWithStaff();
    expect((await trend(c.reception.token)).status).toBe(403);
  });
});

describe('GET /api/reports/daily: doctor (own numbers only)', () => {
  it('needs a login', async () => {
    expect((await request(app).get('/api/reports/daily')).status).toBe(401);
  });

  it('counts only their own patients, and shows no other doctor', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    await visitFor(c, c.doctor, { finish: true });
    await visitFor(c, c.doctor);
    await visitFor(c, doctor2, { finish: true });
    await visitFor(c, doctor2, { finish: true });
    await visitFor(c, doctor2);

    const res = await daily(c.doctor.token);
    expect(res.status).toBe(200);
    const { report } = res.body;
    expect(report.total.totalTokens).toBe(2);
    expect(report.total.seen).toBe(1);
    expect(report.doctors).toHaveLength(1);
    expect(report.doctors[0].doctorId).toBe(c.doctor.id);
    expect(report.doctors[0].totalTokens).toBe(2);
    expect(JSON.stringify(res.body)).not.toContain(doctor2.id);
  });

  it('is not changed by a doctorId in the query', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    await visitFor(c, doctor2, { finish: true });
    const res = await daily(c.doctor.token, `?doctorId=${doctor2.id}`);
    expect(res.status).toBe(200);
    expect(res.body.report.total.totalTokens).toBe(0);
    expect(res.body.report.doctors).toHaveLength(0);
  });

  it('can pick any day or range, still only their own', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    const d3 = addDays(today(), -3);
    await visitFor(c, c.doctor, { finish: true, date: d3 });
    await visitFor(c, c.doctor, { finish: true, date: yesterday() });
    await visitFor(c, doctor2, { finish: true, date: d3 });

    const one = (await daily(c.doctor.token, `?date=${d3}`)).body.report;
    expect(one.total.totalTokens).toBe(1);
    const range = (await daily(c.doctor.token, `?from=${d3}&to=${today()}`)).body.report;
    expect(range.total.totalTokens).toBe(2);
    expect(range.total.seen).toBe(2);
    expect(range.days).toBe(4);
  });

  it('still refuses bad dates and ranges longer than 366 days (400)', async () => {
    const c = await clinicWithStaff();
    expect((await daily(c.doctor.token, '?date=2026-02-31')).status).toBe(400);
    expect((await daily(c.doctor.token, '?from=2026-02-01&to=2026-01-01')).status).toBe(400);
    expect((await daily(c.doctor.token, '?from=2024-01-01&to=2025-01-01')).status).toBe(400);
  });

  it("never shows another clinic's numbers", async () => {
    const mine = await clinicWithStaff();
    const other = await clinicWithStaff();
    await visitFor(other, other.doctor, { finish: true });
    const { report } = (await daily(mine.doctor.token)).body;
    expect(report.total.totalTokens).toBe(0);
  });

  it('ignores a clinicId in the query', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    await visitFor(b, b.doctor);
    const res = await daily(a.doctor.token, `?clinicId=${b.admin.clinicId}&doctorId=${b.doctor.id}`);
    expect(res.status).toBe(200);
    expect(res.body.report.total.totalTokens).toBe(0);
  });

  it('cannot open the chart data (admin only)', async () => {
    const c = await clinicWithStaff();
    expect((await trend(c.doctor.token)).status).toBe(403);
  });
});

describe('daily report: the limits are checked on the server', () => {
  // If the role limits are removed from dailyReportFor (or the route lets a role through
  // without them), the receptionist or doctor below gets the admin's full numbers and this test fails.
  it('gives each role a different answer for the same data', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    await visitFor(c, c.doctor, { finish: true });
    await visitFor(c, doctor2, { finish: true });
    await visitFor(c, doctor2, { finish: true });
    await visitFor(c, doctor2, { finish: true, date: yesterday() });

    const range = `?from=${yesterday()}&to=${today()}`;
    const admin = await daily(c.admin.token, range);
    expect(admin.body.report.total.totalTokens).toBe(4);
    expect(admin.body.report.doctors).toHaveLength(2);

    const doctor = await daily(c.doctor.token, range);
    expect(doctor.body.report.total.totalTokens).toBe(1);
    expect(doctor.body.report.doctors).toHaveLength(1);

    const reception = await daily(c.reception.token, range);
    expect(reception.status).toBe(403);
    expect(reception.body.report).toBeUndefined();

    // and today alone: the receptionist sees every doctor's tokens made today
    expect((await daily(c.reception.token)).body.report.total.totalTokens).toBe(3);
  });

  it('keeps the admin report as it was (every day, every doctor)', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    await visitFor(c, c.doctor, { date: addDays(today(), -10) });
    await visitFor(c, doctor2);
    const { report } = (await daily(c.admin.token, `?from=${addDays(today(), -10)}&to=${today()}`)).body;
    expect(report.total.totalTokens).toBe(2);
    expect(report.doctors).toHaveLength(2);
  });
});
