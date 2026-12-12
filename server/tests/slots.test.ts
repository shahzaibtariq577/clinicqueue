import request from 'supertest';
import { app } from '../src/app';
import { addDays, todayString } from '../src/utils/date';
import { bearer } from './helpers';
import { clinicWithStaff, newPatient } from './phase2helpers';

const nextDay = (weekday: number) => {
  let d = addDays(todayString(), 1);
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== weekday) d = addDays(d, 1);
  return d;
};

async function setup() {
  const s = await clinicWithStaff();
  const patient = await newPatient(s.reception.token);
  const send = (method: 'post' | 'patch', url: string, body: object) =>
    request(app)[method](`/api/appointments${url}`).set(bearer(s.reception.token)).send(body);
  return { ...s, send, base: { patientId: patient.id, doctorId: s.doctor.id } };
}

describe('Appointment slots', () => {
  it('refuses closed days and times outside the slots', async () => {
    const s = await setup();
    expect((await s.send('post', '', { ...s.base, date: nextDay(0) })).status).toBe(400);
    expect((await s.send('post', '', { ...s.base, date: nextDay(1), time: '08:00' })).status).toBe(400);
    expect((await s.send('post', '', { ...s.base, date: nextDay(1), time: '09:05' })).status).toBe(400);
  });

  it('uses the doctor schedule and keeps a waiting list for full days', async () => {
    const s = await setup();
    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, isOpen: true, open: '09:00', close: '09:10' }));
    const saved = await request(app)
      .put(`/api/appointments/schedule/${s.doctor.id}`)
      .set(bearer(s.admin.token))
      .send({ slotMinutes: 10, days });
    expect(saved.status).toBe(200);
    const body = { ...s.base, date: nextDay(1) };
    expect((await s.send('post', '/waiting', body)).status).toBe(400);
    expect((await s.send('post', '', { ...body, time: '09:00' })).status).toBe(201);
    const other = await newPatient(s.reception.token);
    expect((await s.send('post', '', { ...body, patientId: other.id })).status).toBe(409);
    expect((await s.send('post', '/waiting', { ...body, patientId: other.id })).status).toBe(201);
  });

  it('refuses a taken slot and reschedules with a reason', async () => {
    const s = await setup();
    const first = await s.send('post', '', { ...s.base, date: nextDay(1), time: '09:00' });
    expect(first.status).toBe(201);
    const other = await newPatient(s.reception.token, { name: 'Second Patient', phone: '03219998877' });
    expect((await s.send('post', '', { patientId: other.id, doctorId: s.doctor.id, date: nextDay(1), time: '09:00' })).status).toBe(409);

    const url = `/${first.body.appointment.id}/reschedule`;
    expect((await s.send('patch', url, { date: nextDay(2), time: '10:00' })).status).toBe(400);
    const moved = await s.send('patch', url, { date: nextDay(2), time: '10:00', reason: 'Patient asked' });
    expect(moved.status).toBe(200);
    expect(moved.body.appointment.reschedules).toHaveLength(1);
  });
});
