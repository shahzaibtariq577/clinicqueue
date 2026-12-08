import request from 'supertest';
import { app } from '../src/app';
import { Patient } from '../src/models/Patient';
import { bearer, createStaff, registerClinic } from './helpers';
import { newPatient } from './phase2helpers';

beforeEach(async () => {
  await Patient.createIndexes();
});

async function setup() {
  const admin = await registerClinic();
  const reception = await createStaff(admin.token, 'receptionist');
  const doctor = await createStaff(admin.token, 'doctor');
  return { admin, reception, doctor };
}

describe('POST /api/patients', () => {
  it('lets admin and receptionist create a patient', async () => {
    const { admin, reception } = await setup();
    const a = await newPatient(admin.token);
    const r = await newPatient(reception.token);
    expect(a.res.status).toBe(201);
    expect(r.res.status).toBe(201);
    expect(r.res.body.patient).toMatchObject({ name: r.body.name, age: 30, gender: 'male' });
  });

  it('refuses a doctor (403) and a missing token (401)', async () => {
    const { doctor } = await setup();
    expect((await newPatient(doctor.token)).res.status).toBe(403);
    const res = await request(app).post('/api/patients').send({ name: 'Ali', phone: '03001234567' });
    expect(res.status).toBe(401);
  });

  it('saves the phone number in one standard style', async () => {
    const { reception } = await setup();
    const { res } = await newPatient(reception.token, { phone: '0321-1234567' });
    expect(res.body.patient.phone).toBe('923211234567');
  });

  it('rejects the same phone number written in a different style (409)', async () => {
    const { reception } = await setup();
    await newPatient(reception.token, { phone: '03211234567' });
    const again = await newPatient(reception.token, { phone: '+92 321 1234567' });
    expect(again.res.status).toBe(409);
  });

  it('rejects bad input (400)', async () => {
    const { reception } = await setup();
    expect((await newPatient(reception.token, { name: '' })).res.status).toBe(400);
    expect((await newPatient(reception.token, { phone: '123' })).res.status).toBe(400);
    expect((await newPatient(reception.token, { age: 200 })).res.status).toBe(400);
    expect((await newPatient(reception.token, { gender: 'robot' })).res.status).toBe(400);
  });

  it('only accepts a real Pakistan mobile number (WhatsApp links depend on it)', async () => {
    const { reception } = await setup();
    // one digit short, a landline-style number, a foreign number, letters
    for (const phone of ['0321177885', '0412345678', '+1 415 555 0132', '0003333000', 'abcdefghijk']) {
      expect((await newPatient(reception.token, { phone })).res.status).toBe(400);
    }
    // the common ways of writing the same valid number
    const ok = await newPatient(reception.token, { phone: '+92 300 1234567' });
    expect(ok.res.status).toBe(201);
    expect(ok.res.body.patient.phone).toBe('923001234567');
  });

  it('also checks the phone number when a patient is edited', async () => {
    const { reception } = await setup();
    const p = await newPatient(reception.token);
    const bad = await request(app)
      .patch(`/api/patients/${p.id}`)
      .set(bearer(reception.token))
      .send({ phone: '0321177885' });
    expect(bad.status).toBe(400);
    const good = await request(app)
      .patch(`/api/patients/${p.id}`)
      .set(bearer(reception.token))
      .send({ phone: '0321-1778855' });
    expect(good.status).toBe(200);
    expect(good.body.patient.phone).toBe('923211778855');
  });

  it('ignores a clinicId sent in the body', async () => {
    const a = await setup();
    const b = await setup();
    const { id } = await newPatient(a.reception.token, { clinicId: b.admin.clinicId });
    const fromB = await request(app).get(`/api/patients/${id}`).set(bearer(b.admin.token));
    expect(fromB.status).toBe(404);
    const fromA = await request(app).get(`/api/patients/${id}`).set(bearer(a.admin.token));
    expect(fromA.status).toBe(200);
  });

  it('allows the same phone number in two different clinics', async () => {
    const a = await setup();
    const b = await setup();
    expect((await newPatient(a.admin.token, { phone: '03211234567' })).res.status).toBe(201);
    expect((await newPatient(b.admin.token, { phone: '03211234567' })).res.status).toBe(201);
  });
});

describe('GET /api/patients (search)', () => {
  it('finds patients by name and by phone, in any phone style', async () => {
    const { reception } = await setup();
    await newPatient(reception.token, { name: 'Ayesha Khan', phone: '03211234567' });
    await newPatient(reception.token, { name: 'Bilal Ahmed', phone: '03339876543' });

    const byName = await request(app).get('/api/patients?search=ayesha').set(bearer(reception.token));
    expect(byName.body.patients).toHaveLength(1);
    expect(byName.body.patients[0].name).toBe('Ayesha Khan');

    const byPhone = await request(app).get('/api/patients?search=0333987').set(bearer(reception.token));
    expect(byPhone.body.patients).toHaveLength(1);
    expect(byPhone.body.patients[0].name).toBe('Bilal Ahmed');

    const all = await request(app).get('/api/patients').set(bearer(reception.token));
    expect(all.body.patients).toHaveLength(2);
  });

  it('treats special characters in the search as plain text', async () => {
    const { reception } = await setup();
    await newPatient(reception.token, { name: 'Ayesha Khan' });
    const res = await request(app).get('/api/patients?search=.*').set(bearer(reception.token));
    expect(res.status).toBe(200);
    expect(res.body.patients).toHaveLength(0);
  });

  it('lets a doctor read patients, but never see another clinic\'s patients', async () => {
    const a = await setup();
    const b = await setup();
    await newPatient(a.reception.token);
    await newPatient(b.reception.token);
    const res = await request(app).get('/api/patients').set(bearer(a.doctor.token));
    expect(res.status).toBe(200);
    expect(res.body.patients).toHaveLength(1);
  });

  it('refuses a missing token', async () => {
    expect((await request(app).get('/api/patients')).status).toBe(401);
  });
});

describe('GET and PATCH /api/patients/:id', () => {
  it('returns one patient; unknown or badly formed ids give 404', async () => {
    const { reception, doctor } = await setup();
    const { id } = await newPatient(reception.token);
    expect((await request(app).get(`/api/patients/${id}`).set(bearer(doctor.token))).status).toBe(200);
    expect((await request(app).get('/api/patients/not-an-id').set(bearer(reception.token))).status).toBe(404);
    expect(
      (await request(app).get('/api/patients/aaaaaaaaaaaaaaaaaaaaaaaa').set(bearer(reception.token))).status
    ).toBe(404);
  });

  it('lets receptionist and admin edit; refuses a doctor', async () => {
    const { admin, reception, doctor } = await setup();
    const { id } = await newPatient(reception.token);
    const ok = await request(app).patch(`/api/patients/${id}`).set(bearer(reception.token)).send({ name: 'New Name', age: 41 });
    expect(ok.status).toBe(200);
    expect(ok.body.patient).toMatchObject({ name: 'New Name', age: 41 });
    expect((await request(app).patch(`/api/patients/${id}`).set(bearer(admin.token)).send({ age: 42 })).status).toBe(200);
    expect((await request(app).patch(`/api/patients/${id}`).set(bearer(doctor.token)).send({ age: 43 })).status).toBe(403);
  });

  it('rejects an empty update and a phone number that belongs to someone else', async () => {
    const { reception } = await setup();
    const first = await newPatient(reception.token);
    const second = await newPatient(reception.token);
    const empty = await request(app).patch(`/api/patients/${first.id}`).set(bearer(reception.token)).send({});
    expect(empty.status).toBe(400);
    const clash = await request(app)
      .patch(`/api/patients/${first.id}`)
      .set(bearer(reception.token))
      .send({ phone: second.body.phone });
    expect(clash.status).toBe(409);
  });

  it('never lets clinic B read or change clinic A\'s patient', async () => {
    const a = await setup();
    const b = await setup();
    const { id } = await newPatient(a.reception.token);
    expect((await request(app).get(`/api/patients/${id}`).set(bearer(b.admin.token))).status).toBe(404);
    const patch = await request(app).patch(`/api/patients/${id}`).set(bearer(b.admin.token)).send({ name: 'Hacked' });
    expect(patch.status).toBe(404);
    const still = await request(app).get(`/api/patients/${id}`).set(bearer(a.admin.token));
    expect(still.body.patient.name).not.toBe('Hacked');
  });
});
