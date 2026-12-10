import request from 'supertest';
import { app } from '../src/app';
import { Visit } from '../src/models/Visit';
import { addDays, todayString } from '../src/utils/date';
import { bearer, registerClinic } from './helpers';
import { clinicWithStaff, createVisit, newPatient, setStatus } from './phase2helpers';

const trend = (token: string, query = '') =>
  request(app).get(`/api/reports/trend${query}`).set(bearer(token));

type Clinic = Awaited<ReturnType<typeof clinicWithStaff>>;

/** Makes a token, moves it through the statuses, then puts it on the given day. */
async function visitOn(c: Clinic, date: string, steps: string[]) {
  const p = await newPatient(c.reception.token);
  const v = (await createVisit(c.reception.token, p.id, c.doctor.id)).body.visit;
  for (const s of steps) {
    const who = s === 'cancelled' || s === 'no_show' ? c.reception : c.doctor;
    await setStatus(who.token, v.id, s);
  }
  await Visit.updateOne({ _id: v.id }, { $set: { date } });
  return v as { id: string };
}
const done = ['called', 'in_consultation', 'done'];

describe('addDays', () => {
  it('moves across month, year and leap-day borders', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-12-10', 0)).toBe('2026-12-10');
  });
});

describe('GET /api/reports/trend', () => {
  it('is for the admin only', async () => {
    const c = await clinicWithStaff();
    expect((await trend(c.admin.token)).status).toBe(200);
    expect((await trend(c.reception.token)).status).toBe(403);
    expect((await trend(c.doctor.token)).status).toBe(403);
    expect((await request(app).get('/api/reports/trend')).status).toBe(401);
  });

  it('gives the last 7 days by default, oldest first, all zeros when quiet', async () => {
    const admin = await registerClinic();
    const { trend: t } = (await trend(admin.token)).body;
    const today = todayString();
    expect(t.days).toBe(7);
    expect(t.to).toBe(today);
    expect(t.from).toBe(addDays(today, -6));
    expect(t.points).toHaveLength(7);
    expect(t.points[0].date).toBe(addDays(today, -6));
    expect(t.points[6].date).toBe(today);
    expect(t.points.every((p: { tokens: number; seen: number }) => p.tokens === 0 && p.seen === 0)).toBe(true);
    expect(t.totalTokens).toBe(0);
    expect(t.totalSeen).toBe(0);
  });

  it('gives 30 days when asked', async () => {
    const admin = await registerClinic();
    const { trend: t } = (await trend(admin.token, '?days=30')).body;
    expect(t.days).toBe(30);
    expect(t.points).toHaveLength(30);
    expect(t.from).toBe(addDays(todayString(), -29));
  });

  it.each(['0', '1', '14', '31', '365', '-7', 'abc', '7.5', ''])('refuses days=%s', async (value) => {
    const admin = await registerClinic();
    const res = await trend(admin.token, `?days=${value}`);
    expect(res.status).toBe(400);
  });

  it('counts tokens and seen patients on the right day', async () => {
    const c = await clinicWithStaff();
    const today = todayString();
    const d2 = addDays(today, -2);
    const d5 = addDays(today, -5);
    await visitOn(c, today, done);
    await visitOn(c, today, []); // still waiting: a token, not seen
    await visitOn(c, d2, done);
    await visitOn(c, d2, done);
    await visitOn(c, d2, ['no_show']);
    await visitOn(c, d2, ['cancelled']);
    await visitOn(c, d5, done);

    const { trend: t } = (await trend(c.admin.token)).body;
    const at = (date: string) => t.points.find((p: { date: string }) => p.date === date);
    expect(at(today)).toEqual({ date: today, tokens: 2, seen: 1 });
    expect(at(d2)).toEqual({ date: d2, tokens: 4, seen: 2 });
    expect(at(d5)).toEqual({ date: d5, tokens: 1, seen: 1 });
    expect(at(addDays(today, -1))).toEqual({ date: addDays(today, -1), tokens: 0, seen: 0 });
    expect(t.totalTokens).toBe(7);
    expect(t.totalSeen).toBe(4);
  });

  it('keeps days in order with zeros in the gaps', async () => {
    const c = await clinicWithStaff();
    await visitOn(c, addDays(todayString(), -6), done);
    const { trend: t } = (await trend(c.admin.token)).body;
    const dates = t.points.map((p: { date: string }) => p.date);
    expect(dates).toEqual([...dates].sort());
    expect(t.points[0].seen).toBe(1);
    expect(t.points.slice(1).every((p: { seen: number }) => p.seen === 0)).toBe(true);
  });

  it('includes the first day of the window and leaves out the day before it', async () => {
    const c = await clinicWithStaff();
    const today = todayString();
    await visitOn(c, addDays(today, -6), done); // inside 7 days
    await visitOn(c, addDays(today, -7), done); // just outside 7 days, inside 30
    const seven = (await trend(c.admin.token, '?days=7')).body.trend;
    const thirty = (await trend(c.admin.token, '?days=30')).body.trend;
    expect(seven.totalSeen).toBe(1);
    expect(thirty.totalSeen).toBe(2);
  });

  it('ignores visits older than the window', async () => {
    const c = await clinicWithStaff();
    await visitOn(c, addDays(todayString(), -45), done);
    const { trend: t } = (await trend(c.admin.token, '?days=30')).body;
    expect(t.totalTokens).toBe(0);
  });

  it('never counts another clinic', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    await visitOn(a, todayString(), done);
    await visitOn(a, todayString(), done);
    await visitOn(b, todayString(), done);
    expect((await trend(a.admin.token)).body.trend.totalSeen).toBe(2);
    expect((await trend(b.admin.token)).body.trend.totalSeen).toBe(1);
  });

  it('ignores a clinicId sent in the query', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    await visitOn(b, todayString(), done);
    const res = await trend(a.admin.token, `?clinicId=${b.admin.clinicId}`);
    expect(res.status).toBe(200);
    expect(res.body.trend.totalSeen).toBe(0);
  });
});
