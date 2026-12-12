import request from 'supertest';
import { app } from '../src/app';
import { Appointment } from '../src/models/Appointment';
import { addDays, todayString } from '../src/utils/date';
import { bearer } from './helpers';
import { clinicWithStaff, listVisits, newPatient } from './phase2helpers';

const book = (token: string, body: object) => request(app).post('/api/appointments').set(bearer(token)).send(body);
const list = (token: string, query = '') => request(app).get(`/api/appointments${query}`).set(bearer(token));
const cancel = (token: string, id: string) => request(app).patch(`/api/appointments/${id}/cancel`).set(bearer(token));
const checkIn = (token: string, id: string) => request(app).post(`/api/appointments/${id}/check-in`).set(bearer(token));
const patientAppointments = (token: string, patientId: string) =>
  request(app).get(`/api/patients/${patientId}/appointments`).set(bearer(token));

// The next open day (default hours: Sunday is closed).
const tomorrow = () => {
  const d = addDays(todayString(), 1);
  return new Date(`${d}T00:00:00Z`).getUTCDay() === 0 ? addDays(d, 1) : d;
};

async function setup() {
  const staff = await clinicWithStaff();
  const patient = await newPatient(staff.reception.token);
  return { ...staff, patientId: patient.id };
}

/** An appointment dated today (the API refuses to book today, so it is saved directly). */
async function todayAppointment(s: Awaited<ReturnType<typeof setup>>) {
  const doc = await Appointment.create({
    clinicId: s.admin.clinicId,
    patientId: s.patientId,
    doctorId: s.doctor.id,
    date: todayString(),
    status: 'booked',
    createdBy: s.reception.id,
  });
  return doc.id as string;
}

describe('Appointments', () => {
  it('books a future date and lists it', async () => {
    const s = await setup();
    const res = await book(s.reception.token, { patientId: s.patientId, doctorId: s.doctor.id, date: tomorrow(), time: '09:30', note: 'Check-up' });
    expect(res.status).toBe(201);
    expect(res.body.appointment).toMatchObject({ date: tomorrow(), time: '09:30', note: 'Check-up', status: 'booked', visitId: null });
    const all = await list(s.admin.token);
    expect(all.status).toBe(200);
    expect(all.body.appointments).toHaveLength(1);
    expect(all.body.appointments[0].patient.id).toBe(s.patientId);
  });

  it('needs a login and blocks the doctor', async () => {
    const s = await setup();
    expect((await request(app).get('/api/appointments')).status).toBe(401);
    expect((await list(s.doctor.token)).status).toBe(403);
    expect((await book(s.doctor.token, { patientId: s.patientId, doctorId: s.doctor.id, date: tomorrow() })).status).toBe(403);
  });

  it('refuses today, past days, bad dates and bad times', async () => {
    const s = await setup();
    const base = { patientId: s.patientId, doctorId: s.doctor.id };
    expect((await book(s.admin.token, { ...base, date: todayString() })).status).toBe(400);
    expect((await book(s.admin.token, { ...base, date: addDays(todayString(), -1) })).status).toBe(400);
    expect((await book(s.admin.token, { ...base, date: addDays(todayString(), 91) })).status).toBe(400);
    expect((await book(s.admin.token, { ...base, date: '2099-02-31' })).status).toBe(400);
    expect((await book(s.admin.token, { ...base, date: tomorrow(), time: '25:00' })).status).toBe(400);
    expect((await book(s.admin.token, { ...base, patientId: 'abc', date: tomorrow() })).status).toBe(400);
  });

  it('refuses a second open booking for the same patient, doctor and day', async () => {
    const s = await setup();
    const body = { patientId: s.patientId, doctorId: s.doctor.id, date: tomorrow() };
    expect((await book(s.admin.token, body)).status).toBe(201);
    expect((await book(s.admin.token, body)).status).toBe(409);
  });

  it('cancels once, and then allows booking again', async () => {
    const s = await setup();
    const body = { patientId: s.patientId, doctorId: s.doctor.id, date: tomorrow() };
    const id = (await book(s.admin.token, body)).body.appointment.id as string;
    const done = await cancel(s.reception.token, id);
    expect(done.status).toBe(200);
    expect(done.body.appointment.status).toBe('cancelled');
    expect((await cancel(s.reception.token, id)).status).toBe(409);
    expect((await book(s.admin.token, body)).status).toBe(201);
  });

  it('checks in a booking made for today: one token with its number, only once', async () => {
    const s = await setup();
    const id = await todayAppointment(s);
    const res = await checkIn(s.reception.token, id);
    expect(res.status).toBe(201);
    expect(res.body.visit).toMatchObject({ tokenNumber: 1, status: 'waiting' });
    expect(res.body.appointment).toMatchObject({ status: 'converted', visitId: res.body.visit.id, tokenNumber: 1 });
    expect((await checkIn(s.reception.token, id)).status).toBe(409);
    const visits = await listVisits(s.reception.token);
    expect(visits.body.visits).toHaveLength(1);
  });

  it('makes only one token when check-in is sent twice at the same moment', async () => {
    const s = await setup();
    const id = await todayAppointment(s);
    const results = await Promise.all([checkIn(s.reception.token, id), checkIn(s.reception.token, id)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await listVisits(s.reception.token)).body.visits).toHaveLength(1);
  });

  it('does not check in a cancelled booking', async () => {
    const s = await setup();
    const id = await todayAppointment(s);
    expect((await cancel(s.reception.token, id)).status).toBe(200);
    expect((await checkIn(s.reception.token, id)).status).toBe(409);
    expect((await listVisits(s.reception.token)).body.visits).toHaveLength(0);
  });

  it('works for a patient registered just before booking, and the phone cannot be saved twice', async () => {
    const s = await setup();
    const fresh = await newPatient(s.reception.token, { phone: '03211234567' });
    expect(fresh.res.status).toBe(201);
    expect((await book(s.reception.token, { patientId: fresh.id, doctorId: s.doctor.id, date: tomorrow() })).status).toBe(201);
    const again = await newPatient(s.reception.token, { name: 'Same Phone', phone: '0321-1234567' });
    expect(again.res.status).toBe(409);
    const found = await request(app).get('/api/patients?search=923211234567').set(bearer(s.reception.token));
    expect(found.body.patients.map((p: { id: string }) => p.id)).toContain(fresh.id);
  });

  it('still creates a walk-in token without an appointment', async () => {
    const s = await setup();
    const res = await request(app).post('/api/visits').set(bearer(s.reception.token)).send({ patientId: s.patientId, doctorId: s.doctor.id });
    expect(res.status).toBe(201);
    expect(res.body.visit.tokenNumber).toBe(1);
  });

  it('shows the appointments of one patient, with doctor, status and token', async () => {
    const s = await setup();
    await book(s.admin.token, { patientId: s.patientId, doctorId: s.doctor.id, date: tomorrow() });
    const id = await todayAppointment(s);
    await checkIn(s.reception.token, id);
    const res = await patientAppointments(s.reception.token, s.patientId);
    expect(res.status).toBe(200);
    expect(res.body.appointments).toHaveLength(2);
    expect(res.body.appointments[0]).toMatchObject({ date: tomorrow(), status: 'booked', tokenNumber: null });
    expect(res.body.appointments[1]).toMatchObject({ status: 'converted', tokenNumber: 1 });
    expect(res.body.appointments[1].doctor.id).toBe(s.doctor.id);
  });

  it('protects the patient appointments list', async () => {
    const a = await setup();
    const b = await setup();
    expect((await request(app).get(`/api/patients/${a.patientId}/appointments`)).status).toBe(401);
    expect((await patientAppointments(a.doctor.token, a.patientId)).status).toBe(403);
    expect((await patientAppointments(b.admin.token, a.patientId)).status).toBe(404);
    expect((await patientAppointments(a.admin.token, 'abc')).status).toBe(404);
  });

  it('does not check in a future booking', async () => {
    const s = await setup();
    const id = (await book(s.admin.token, { patientId: s.patientId, doctorId: s.doctor.id, date: tomorrow() })).body.appointment.id as string;
    expect((await checkIn(s.admin.token, id)).status).toBe(400);
    expect((await list(s.admin.token)).body.appointments[0].status).toBe('booked');
  });

  it('puts the booking back when the patient already has a token today', async () => {
    const s = await setup();
    await request(app).post('/api/visits').set(bearer(s.reception.token)).send({ patientId: s.patientId, doctorId: s.doctor.id });
    const id = await todayAppointment(s);
    expect((await checkIn(s.reception.token, id)).status).toBe(409);
    const after = await list(s.admin.token, `?from=${todayString()}&to=${todayString()}`);
    expect(after.body.appointments[0].status).toBe('booked');
  });

  it('keeps clinics apart', async () => {
    const a = await setup();
    const b = await setup();
    const id = (await book(a.admin.token, { patientId: a.patientId, doctorId: a.doctor.id, date: tomorrow() })).body.appointment.id as string;
    expect((await book(b.admin.token, { patientId: a.patientId, doctorId: b.doctor.id, date: tomorrow() })).status).toBe(404);
    expect((await book(b.admin.token, { patientId: b.patientId, doctorId: a.doctor.id, date: tomorrow() })).status).toBe(404);
    expect((await cancel(b.admin.token, id)).status).toBe(404);
    expect((await checkIn(b.admin.token, id)).status).toBe(404);
    expect((await list(b.admin.token)).body.appointments).toHaveLength(0);
  });
});
