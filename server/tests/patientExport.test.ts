import { Types } from 'mongoose';
import request from 'supertest';
import { app } from '../src/app';
import { Patient } from '../src/models/Patient';
import { todayString } from '../src/utils/date';
import { bearer } from './helpers';
import { clinicWithStaff, newPatient } from './phase2helpers';

const URL = '/api/patients/export/csv';

const exportCsv = (token: string) =>
  request(app)
    .get(URL)
    .set(bearer(token))
    .buffer(true)
    .parse((res, cb) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (data += chunk));
      res.on('end', () => cb(null, data));
    });

/** The file text without the BOM, split into lines. */
const lines = (body: string) => body.replace(/^﻿/, '').split('\r\n').filter((l) => l !== '');

const HEADER = 'Name,Phone,Age,Gender,Added on';

describe('GET /api/patients/export/csv: who can open it', () => {
  it('needs a login (401)', async () => {
    expect((await request(app).get(URL)).status).toBe(401);
  });

  it('gives the receptionist the same file as the admin', async () => {
    const c = await clinicWithStaff();
    await newPatient(c.reception.token, { name: 'Shared Patient' });
    const admin = await exportCsv(c.admin.token);
    const reception = await exportCsv(c.reception.token);
    expect(reception.status).toBe(200);
    expect(reception.headers['content-type']).toMatch(/^text\/csv/);
    expect(reception.body).toBe(admin.body);
    expect(reception.body as string).toContain('Shared Patient');
  });

  it('refuses the doctor (403)', async () => {
    const c = await clinicWithStaff();
    await newPatient(c.reception.token, { name: 'Secret Patient' });
    const res = await exportCsv(c.doctor.token);
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).not.toContain('Secret Patient');
  });

  it('is not shadowed by GET /patients/:id (it is not read as a patient id)', async () => {
    const c = await clinicWithStaff();
    const res = await exportCsv(c.admin.token);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
  });
});

describe('GET /api/patients/export/csv: the file', () => {
  it('sends a CSV file with a name, no caching and a BOM for Excel', async () => {
    const c = await clinicWithStaff();
    await newPatient(c.reception.token);
    const res = await exportCsv(c.admin.token);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv; charset=utf-8/);
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="clinicqueue-patients-${todayString()}.csv"`
    );
    expect(res.headers['cache-control']).toBe('no-store');
    expect((res.body as string).startsWith('﻿')).toBe(true);
  });

  it('has a header and one row per patient, A to Z, with the phone written like 0321-1234567', async () => {
    const c = await clinicWithStaff();
    await newPatient(c.reception.token, { name: 'zahid Khan', phone: '0321-1234567', age: 40, gender: 'male' });
    await newPatient(c.reception.token, { name: 'Amna Bibi', phone: '03001112222', age: 8, gender: 'female' });
    await newPatient(c.reception.token, { name: 'bilal Ahmed', phone: '03451112233' });

    const rows = lines((await exportCsv(c.admin.token)).body as string);
    expect(rows[0]).toBe(HEADER);
    expect(rows).toHaveLength(4);
    expect(rows[1]).toBe(`Amna Bibi,0300-1112222,8,female,${todayString()}`);
    expect(rows[2]!.split(',').slice(0, 2)).toEqual(['bilal Ahmed', '0345-1112233']);
    expect(rows[3]).toBe(`zahid Khan,0321-1234567,40,male,${todayString()}`);
  });

  it('leaves age and gender empty when they are not set', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token, { name: 'No Details', phone: '03005550000' });
    await Patient.updateOne({ _id: p.id }, { $unset: { age: 1, gender: 1 } });
    const rows = lines((await exportCsv(c.admin.token)).body as string);
    expect(rows[1]).toBe(`No Details,0300-5550000,,,${todayString()}`);
  });

  it('writes only the header when the clinic has no patients', async () => {
    const c = await clinicWithStaff();
    const rows = lines((await exportCsv(c.admin.token)).body as string);
    expect(rows).toEqual([HEADER]);
  });

  it('makes a name safe (quotes, commas, Excel formulas)', async () => {
    const c = await clinicWithStaff();
    await newPatient(c.reception.token, { name: '=HYPERLINK("http://x"),Evil' });
    await newPatient(c.reception.token, { name: '@SUM(A1:A9)', phone: '03005550001' });
    await newPatient(c.reception.token, { name: 'Khan, Ali', phone: '03005550002' });
    const body = (await exportCsv(c.admin.token)).body as string;
    expect(body).toContain('"\'=HYPERLINK(""http://x""),Evil"');
    expect(body).toContain("'@SUM(A1:A9)");
    expect(body).toContain('"Khan, Ali"');
    expect(body).not.toMatch(/(^|,)[=@]/m);
  });

  it('writes the day added in clinic time', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    // 23:30 UTC on 1 March is already 2 March in Pakistan (UTC+5).
    await Patient.collection.updateOne({ _id: new Types.ObjectId(p.id) }, { $set: { createdAt: new Date('2026-03-01T23:30:00Z') } });
    const rows = lines((await exportCsv(c.admin.token)).body as string);
    expect(rows[1]!.endsWith(',2026-03-02')).toBe(true);
  });
});

describe('GET /api/patients/export/csv: clinic isolation', () => {
  it("never includes another clinic's patients", async () => {
    const mine = await clinicWithStaff();
    const other = await clinicWithStaff();
    await newPatient(mine.reception.token, { name: 'My Patient' });
    await newPatient(other.reception.token, { name: 'Other Clinic Patient', phone: '03007770000' });

    const body = (await exportCsv(mine.admin.token)).body as string;
    expect(lines(body)).toHaveLength(2);
    expect(body).toContain('My Patient');
    expect(body).not.toContain('Other Clinic Patient');
    expect(body).not.toContain('0300-7770000');
  });

  it('ignores a clinicId sent in the query', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    await newPatient(b.reception.token, { name: 'Other Clinic Patient' });
    const res = await request(app)
      .get(`${URL}?clinicId=${b.admin.clinicId}`)
      .set(bearer(a.admin.token))
      .buffer(true)
      .parse((r, cb) => {
        let data = '';
        r.setEncoding('utf8');
        r.on('data', (chunk: string) => (data += chunk));
        r.on('end', () => cb(null, data));
      });
    expect(res.status).toBe(200);
    expect(lines(res.body as string)).toEqual([HEADER]);
  });
});

describe('patient export: the role check is on the server', () => {
  // If requireRole(...) is removed from the route, the doctor gets the whole patient list (200)
  // and this test fails.
  it('gives admin and receptionist the file and the doctor a 403 for the same data', async () => {
    const c = await clinicWithStaff();
    await newPatient(c.reception.token, { name: 'Private Name' });

    for (const token of [c.admin.token, c.reception.token]) {
      const res = await exportCsv(token);
      expect(res.status).toBe(200);
      expect(res.body as string).toContain('Private Name');
    }

    const doctor = await exportCsv(c.doctor.token);
    expect(doctor.status).toBe(403);
    expect(JSON.stringify(doctor.body)).not.toContain('Private Name');
  });

  it('keeps a receptionist inside their own clinic', async () => {
    const mine = await clinicWithStaff();
    const other = await clinicWithStaff();
    await newPatient(other.reception.token, { name: 'Other Clinic Patient' });
    const body = (await exportCsv(mine.reception.token)).body as string;
    expect(lines(body)).toEqual([HEADER]);
    expect(body).not.toContain('Other Clinic Patient');
  });
});
