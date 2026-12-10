import request from 'supertest';
import { app } from '../src/app';
import { Clinic } from '../src/models/Clinic';
import { bearer, createStaff, registerClinic } from './helpers';
import { clinicWithStaff, createVisit, newPatient } from './phase2helpers';

const get = (token: string) => request(app).get('/api/clinic/settings').set(bearer(token));
const patch = (token: string, body: Record<string, unknown>) =>
  request(app).patch('/api/clinic/settings').set(bearer(token)).send(body);

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const week = (over: Record<string, Record<string, unknown>> = {}) =>
  DAYS.map((day) => ({ day, isOpen: true, open: '09:00', close: '17:00', ...(over[day] ?? {}) }));

describe('GET /api/clinic/settings', () => {
  it('returns the clinic details and the defaults for a new clinic', async () => {
    const admin = await registerClinic({ clinicName: 'Noor Clinic', clinicPhone: '03001234567', clinicAddress: 'Jail Road' });
    const res = await get(admin.token);
    expect(res.status).toBe(200);
    expect(res.body.clinic).toMatchObject({
      id: admin.clinicId,
      name: 'Noor Clinic',
      phone: '03001234567',
      address: 'Jail Road',
      settings: { defaultConsultMinutes: 10, doctorFee: 0 },
    });
    const hours = res.body.clinic.settings.workingHours;
    expect(hours.map((d: { day: string }) => d.day)).toEqual([...DAYS]);
    expect(hours[0]).toEqual({ day: 'mon', isOpen: true, open: '09:00', close: '17:00' });
    expect(hours[6]).toMatchObject({ day: 'sun', isOpen: false });
  });

  it.each(['receptionist', 'doctor'] as const)('%s can read the settings', async (role) => {
    const admin = await registerClinic();
    const staff = await createStaff(admin.token, role);
    const res = await get(staff.token);
    expect(res.status).toBe(200);
    expect(res.body.clinic.id).toBe(admin.clinicId);
  });

  it('needs a login', async () => {
    const res = await request(app).get('/api/clinic/settings');
    expect(res.status).toBe(401);
  });

  it('shows the defaults for an older clinic that has no saved hours or fee', async () => {
    const admin = await registerClinic();
    await Clinic.collection.updateOne(
      { name: { $exists: true } },
      { $unset: { 'settings.workingHours': '', 'settings.doctorFee': '' } }
    );
    const res = await get(admin.token);
    expect(res.status).toBe(200);
    expect(res.body.clinic.settings.doctorFee).toBe(0);
    expect(res.body.clinic.settings.workingHours).toHaveLength(7);
  });

  it('also appears in GET /api/auth/me', async () => {
    const admin = await registerClinic();
    const me = await request(app).get('/api/auth/me').set(bearer(admin.token));
    expect(me.body.clinic.settings.doctorFee).toBe(0);
    expect(me.body.clinic.settings.workingHours).toHaveLength(7);
    expect(me.body.clinic.settings.defaultConsultMinutes).toBe(10);
  });
});

describe('PATCH /api/clinic/settings (admin)', () => {
  it('updates details, minutes, fee and working hours, and saves them', async () => {
    const admin = await registerClinic();
    const hours = week({ fri: { open: '14:00', close: '20:00' }, sun: { isOpen: false } });
    const res = await patch(admin.token, {
      name: '  City Care  ',
      phone: '03111234567',
      address: 'Main Bazaar, Faisalabad',
      defaultConsultMinutes: 15,
      doctorFee: 1500,
      workingHours: hours,
    });
    expect(res.status).toBe(200);
    expect(res.body.clinic.name).toBe('City Care'); // trimmed
    expect(res.body.clinic.settings.defaultConsultMinutes).toBe(15);
    expect(res.body.clinic.settings.doctorFee).toBe(1500);

    const again = await get(admin.token);
    expect(again.body.clinic.phone).toBe('03111234567');
    expect(again.body.clinic.address).toBe('Main Bazaar, Faisalabad');
    expect(again.body.clinic.settings.workingHours).toEqual(hours);

    const me = await request(app).get('/api/auth/me').set(bearer(admin.token));
    expect(me.body.clinic.name).toBe('City Care');
    expect(me.body.clinic.settings.doctorFee).toBe(1500);
  });

  it('changes only the fields that were sent', async () => {
    const admin = await registerClinic({ clinicName: 'Stay Same' });
    await patch(admin.token, { doctorFee: 800, defaultConsultMinutes: 12 });
    const res = await patch(admin.token, { doctorFee: 900 });
    expect(res.status).toBe(200);
    expect(res.body.clinic.name).toBe('Stay Same');
    expect(res.body.clinic.settings.doctorFee).toBe(900);
    expect(res.body.clinic.settings.defaultConsultMinutes).toBe(12);
  });

  it('allows a fee of 0 and the limits 1 and 120 minutes', async () => {
    const admin = await registerClinic();
    expect((await patch(admin.token, { doctorFee: 0 })).status).toBe(200);
    expect((await patch(admin.token, { defaultConsultMinutes: 1 })).status).toBe(200);
    expect((await patch(admin.token, { defaultConsultMinutes: 120 })).status).toBe(200);
  });

  it('saves the days from Monday to Sunday even if they were sent in another order', async () => {
    const admin = await registerClinic();
    const res = await patch(admin.token, { workingHours: week().reverse() });
    expect(res.status).toBe(200);
    expect(res.body.clinic.settings.workingHours.map((d: { day: string }) => d.day)).toEqual([...DAYS]);
  });

  it('lets a closed day keep any times', async () => {
    const admin = await registerClinic();
    const res = await patch(admin.token, { workingHours: week({ sat: { isOpen: false, open: '18:00', close: '08:00' } }) });
    expect(res.status).toBe(200);
  });

  it('a new consultation length changes the patient wait estimate', async () => {
    const c = await clinicWithStaff();
    const p1 = await newPatient(c.reception.token);
    const p2 = await newPatient(c.reception.token);
    const v1 = await createVisit(c.reception.token, p1.id, c.doctor.id);
    const v2 = await createVisit(c.reception.token, p2.id, c.doctor.id);
    const track = (id: string) => request(app).get(`/api/public/track/${id}`);

    expect((await track(v2.body.visit.trackingId)).body.estimatedWait).toEqual({ minMinutes: 5, maxMinutes: 15 });
    await patch(c.admin.token, { defaultConsultMinutes: 20 });
    expect((await track(v2.body.visit.trackingId)).body.estimatedWait).toEqual({ minMinutes: 10, maxMinutes: 30 });
    expect(v1.status).toBe(201);
  });
});

describe('PATCH /api/clinic/settings: who may change it', () => {
  it.each(['receptionist', 'doctor'] as const)('%s gets 403 and nothing changes', async (role) => {
    const admin = await registerClinic({ clinicName: 'Untouched' });
    const staff = await createStaff(admin.token, role);
    const res = await patch(staff.token, { name: 'Hacked', doctorFee: 99999 });
    expect(res.status).toBe(403);
    const after = await get(admin.token);
    expect(after.body.clinic.name).toBe('Untouched');
    expect(after.body.clinic.settings.doctorFee).toBe(0);
  });

  it('needs a login', async () => {
    const res = await request(app).patch('/api/clinic/settings').send({ doctorFee: 10 });
    expect(res.status).toBe(401);
  });

  it('a deactivated admin can no longer change settings', async () => {
    const admin = await registerClinic();
    const { User } = await import('../src/models/User');
    await User.updateOne({ email: admin.email }, { $set: { isActive: false } });
    const res = await patch(admin.token, { doctorFee: 10 });
    expect(res.status).toBe(401);
  });
});

describe('PATCH /api/clinic/settings: clinic isolation', () => {
  it('one clinic cannot change or see another clinic', async () => {
    const a = await registerClinic({ clinicName: 'Clinic A' });
    const b = await registerClinic({ clinicName: 'Clinic B' });
    await patch(a.token, { name: 'A Renamed', doctorFee: 500 });

    const seenByB = await get(b.token);
    expect(seenByB.body.clinic.name).toBe('Clinic B');
    expect(seenByB.body.clinic.settings.doctorFee).toBe(0);
    expect(seenByB.body.clinic.id).toBe(b.clinicId);
  });

  it('ignores a clinicId sent in the body or the URL', async () => {
    const a = await registerClinic({ clinicName: 'Clinic A' });
    const b = await registerClinic({ clinicName: 'Clinic B' });
    const res = await request(app)
      .patch(`/api/clinic/settings?clinicId=${b.clinicId}`)
      .set(bearer(a.token))
      .send({ name: 'Changed By A', clinicId: b.clinicId, _id: b.clinicId });
    expect(res.status).toBe(200);
    expect(res.body.clinic.id).toBe(a.clinicId);

    const b2 = await get(b.token);
    expect(b2.body.clinic.name).toBe('Clinic B');
  });
});

describe('PATCH /api/clinic/settings: validation', () => {
  it('refuses an empty body', async () => {
    const admin = await registerClinic();
    expect((await patch(admin.token, {})).status).toBe(400);
  });

  it.each([
    ['minutes 0', { defaultConsultMinutes: 0 }],
    ['minutes 121', { defaultConsultMinutes: 121 }],
    ['minutes 5.5', { defaultConsultMinutes: 5.5 }],
    ['minutes as text', { defaultConsultMinutes: '10' }],
    ['negative fee', { doctorFee: -1 }],
    ['fee with paisa', { doctorFee: 10.5 }],
    ['fee too big', { doctorFee: 1_000_001 }],
    ['fee as text', { doctorFee: '500' }],
    ['one-letter name', { name: 'A' }],
    ['blank name', { name: '   ' }],
    ['short phone', { phone: '123' }],
    ['one-letter address', { address: 'x' }],
  ])('refuses %s', async (_label, body) => {
    const admin = await registerClinic();
    const res = await patch(admin.token, body);
    expect(res.status).toBe(400);
  });

  it.each([
    ['6 days', week().slice(0, 6)],
    ['8 days', [...week(), { day: 'mon', isOpen: true, open: '09:00', close: '17:00' }]],
    ['a repeated day', week().map((d, i) => (i === 1 ? { ...d, day: 'mon' } : d))],
    ['an unknown day', week().map((d, i) => (i === 0 ? { ...d, day: 'funday' } : d))],
    ['time 9:00 (no leading zero)', week({ mon: { open: '9:00' } })],
    ['time 24:00', week({ mon: { close: '24:00' } })],
    ['time 12:60', week({ mon: { close: '12:60' } })],
    ['close before open on an open day', week({ tue: { open: '17:00', close: '09:00' } })],
    ['close same as open on an open day', week({ tue: { open: '09:00', close: '09:00' } })],
    ['isOpen as text', week({ wed: { isOpen: 'yes' } })],
  ])('refuses working hours with %s', async (_label, workingHours) => {
    const admin = await registerClinic();
    const res = await patch(admin.token, { workingHours });
    expect(res.status).toBe(400);
  });

  it('does not save anything when one field is wrong', async () => {
    const admin = await registerClinic({ clinicName: 'Keep Me' });
    const res = await patch(admin.token, { name: 'New Name', doctorFee: -5 });
    expect(res.status).toBe(400);
    expect((await get(admin.token)).body.clinic.name).toBe('Keep Me');
  });
});
