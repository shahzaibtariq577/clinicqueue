import request from 'supertest';
import { app } from '../src/app';
import { Visit } from '../src/models/Visit';
import { csvCell, fileSafe, toCsv } from '../src/utils/csv';
import { addDays, todayString } from '../src/utils/date';
import { bearer, createStaff } from './helpers';
import { clinicWithStaff, createVisit, newPatient, setStatus } from './phase2helpers';

const csv = (token: string, query = '') =>
  request(app)
    .get(`/api/reports/daily/csv${query}`)
    .set(bearer(token))
    .buffer(true)
    .parse((res, cb) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (data += chunk));
      res.on('end', () => cb(null, data));
    });

type Clinic = Awaited<ReturnType<typeof clinicWithStaff>>;
type Doctor = Clinic['doctor'];

async function visitFor(c: Clinic, doctor: Doctor, opts: { finish?: boolean; date?: string } = {}) {
  const p = await newPatient(c.reception.token);
  const v = (await createVisit(c.reception.token, p.id, doctor.id)).body.visit;
  if (opts.finish) {
    for (const s of ['called', 'in_consultation', 'done']) await setStatus(doctor.token, v.id, s);
  }
  if (opts.date) await Visit.updateOne({ _id: v.id }, { $set: { date: opts.date } });
  return v as { id: string };
}

/** The file text without the BOM, split into lines. */
const lines = (body: string) => body.replace(/^﻿/, '').split('\r\n').filter((l) => l !== '');

const today = () => todayString();
const yesterday = () => addDays(todayString(), -1);

const HEADER = 'From,To,Doctor,Tokens,Seen,No-show,Cancelled,Still open,Avg wait (min),Avg consultation (min)';

describe('csv helpers', () => {
  it('leaves plain text and numbers alone', () => {
    expect(csvCell('Dr Ali')).toBe('Dr Ali');
    expect(csvCell(12)).toBe('12');
    expect(csvCell(0)).toBe('0');
    expect(csvCell(7.5)).toBe('7.5');
  });

  it('writes null, undefined and bad numbers as an empty cell', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(NaN)).toBe('');
  });

  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('Ali, Khan')).toBe('"Ali, Khan"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('a\nb')).toBe('"a\nb"');
  });

  it.each(['=1+1', '+92300', '-5', '@SUM(A1)', '\tx'])('stops %j from running as a formula', (text) => {
    expect(csvCell(text).startsWith("'") || csvCell(text).startsWith('"\'')).toBe(true);
  });

  it('does not change a negative number', () => {
    expect(csvCell(-5)).toBe('-5');
  });

  it('ends every line with CRLF', () => {
    expect(toCsv([['a', 'b'], [1, 2]])).toBe('a,b\r\n1,2\r\n');
  });

  it('keeps only safe characters in file names', () => {
    expect(fileSafe('2026-12-10')).toBe('2026-12-10');
    expect(fileSafe('../../x"\r\n')).toBe('x');
  });
});

describe('GET /api/reports/daily/csv', () => {
  it('needs a login', async () => {
    expect((await request(app).get('/api/reports/daily/csv')).status).toBe(401);
  });

  it('sends a CSV file for the admin, with a file name and no caching', async () => {
    const c = await clinicWithStaff();
    await visitFor(c, c.doctor, { finish: true });
    const res = await csv(c.admin.token, `?from=${yesterday()}&to=${today()}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="clinicqueue-report-${yesterday()}-to-${today()}.csv"`
    );
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.startsWith('﻿')).toBe(true);
  });

  it('has a header, one row per doctor and an All doctors row', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor', { name: 'Zed Doctor' });
    await visitFor(c, c.doctor, { finish: true });
    await visitFor(c, c.doctor);
    await visitFor(c, doctor2, { finish: true });

    const rows = lines((await csv(c.admin.token)).body as string);
    expect(rows[0]).toBe(HEADER);
    expect(rows).toHaveLength(4); // header + 2 doctors + total
    const total = rows[3]!.split(',');
    expect(total.slice(0, 5)).toEqual([today(), today(), 'All doctors', '3', '2']);
  });

  it('matches the numbers of the JSON report', async () => {
    const c = await clinicWithStaff();
    await visitFor(c, c.doctor, { finish: true });
    await visitFor(c, c.doctor);
    const json = (await request(app).get('/api/reports/daily').set(bearer(c.admin.token))).body.report;
    const rows = lines((await csv(c.admin.token)).body as string);
    const cells = rows[rows.length - 1]!.split(',');
    expect(Number(cells[3])).toBe(json.total.totalTokens);
    expect(Number(cells[4])).toBe(json.total.seen);
    expect(Number(cells[7])).toBe(json.total.stillOpen);
  });

  it('writes only the header and a zero total on a quiet day', async () => {
    const c = await clinicWithStaff();
    const rows = lines((await csv(c.admin.token)).body as string);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toBe(`${today()},${today()},All doctors,0,0,0,0,0,,`);
  });

  it('makes a doctor name safe (quotes, commas, formulas)', async () => {
    const c = await clinicWithStaff();
    const evil = await createStaff(c.admin.token, 'doctor', { name: '=HYPERLINK("http://x"),Dr' });
    await visitFor(c, evil);
    const body = (await csv(c.admin.token)).body as string;
    expect(body).toContain('"\'=HYPERLINK(""http://x""),Dr"');
    expect(body).not.toMatch(/(^|,)=HYPERLINK/m);
  });

  it('refuses bad dates, From after To, and more than 366 days (400)', async () => {
    const c = await clinicWithStaff();
    expect((await csv(c.admin.token, '?date=2026-02-31')).status).toBe(400);
    expect((await csv(c.admin.token, '?from=2026-02-01&to=2026-01-01')).status).toBe(400);
    expect((await csv(c.admin.token, '?from=2024-01-01&to=2025-01-01')).status).toBe(400);
  });

  it("never includes another clinic's numbers, and ignores a clinicId in the query", async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    await visitFor(b, b.doctor, { finish: true });
    const rows = lines((await csv(a.admin.token, `?clinicId=${b.admin.clinicId}`)).body as string);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.split(',')[3]).toBe('0');
  });
});

describe('GET /api/reports/daily/csv: role limits', () => {
  it("receptionist: today's file only, a past day is refused (403)", async () => {
    const c = await clinicWithStaff();
    await visitFor(c, c.doctor, { date: yesterday() });
    expect((await csv(c.reception.token)).status).toBe(200);
    expect((await csv(c.reception.token, `?date=${today()}`)).status).toBe(200);
    const past = await csv(c.reception.token, `?date=${yesterday()}`);
    expect(past.status).toBe(403);
    expect(String(past.body)).not.toContain('All doctors');
    expect((await csv(c.reception.token, `?from=${yesterday()}&to=${today()}`)).status).toBe(403);
  });

  it('doctor: only their own numbers, and no All doctors row', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor', { name: 'Other Doctor Name' });
    await visitFor(c, c.doctor, { finish: true });
    await visitFor(c, doctor2, { finish: true });
    await visitFor(c, doctor2, { finish: true });

    const body = (await csv(c.doctor.token, `?doctorId=${doctor2.id}`)).body as string;
    const rows = lines(body);
    expect(rows).toHaveLength(2); // header + own row only
    expect(rows[1]!.split(',').slice(3, 5)).toEqual(['1', '1']);
    expect(body).not.toContain('Other Doctor Name');
    expect(body).not.toContain('All doctors');
  });

  it('doctor can pick a past range', async () => {
    const c = await clinicWithStaff();
    await visitFor(c, c.doctor, { finish: true, date: addDays(today(), -3) });
    const rows = lines((await csv(c.doctor.token, `?from=${addDays(today(), -3)}&to=${today()}`)).body as string);
    expect(rows[1]!.split(',').slice(3, 5)).toEqual(['1', '1']);
  });

  // If the role limits are removed, the receptionist gets a past day (200) and the doctor gets
  // every doctor's rows, so this test fails.
  it('gives each role a different file for the same data', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor', { name: 'Second Doctor' });
    await visitFor(c, c.doctor, { finish: true });
    await visitFor(c, doctor2, { finish: true });
    const range = `?from=${yesterday()}&to=${today()}`;

    expect(lines((await csv(c.admin.token, range)).body as string)).toHaveLength(4);
    expect(lines((await csv(c.doctor.token, range)).body as string)).toHaveLength(2);
    expect((await csv(c.reception.token, range)).status).toBe(403);
  });
});
