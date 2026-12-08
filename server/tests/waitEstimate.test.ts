import request from 'supertest';
import { app } from '../src/app';
import { Clinic } from '../src/models/Clinic';
import { Visit } from '../src/models/Visit';
import { estimateWait, minutesPerPatient } from '../src/utils/waitEstimate';
import { clinicWithStaff, createVisit, newPatient, setStatus } from './phase2helpers';

const track = (trackingId: string) => request(app).get(`/api/public/track/${trackingId}`);

describe('estimateWait (pure function)', () => {
  it('gives a range, in steps of 5, and the top is always above the bottom', () => {
    const w = estimateWait({ patientsAhead: 3, someoneInConsultation: false, minutesPerPatient: 10 });
    expect(w).toEqual({ minMinutes: 20, maxMinutes: 40 }); // base 30 -> 21..39 -> 20..40
    for (const ahead of [0, 1, 2, 5, 9, 30]) {
      for (const m of [1, 5, 10, 25]) {
        const r = estimateWait({ patientsAhead: ahead, someoneInConsultation: ahead % 2 === 0, minutesPerPatient: m });
        expect(r.minMinutes % 5).toBe(0);
        expect(r.maxMinutes % 5).toBe(0);
        expect(r.maxMinutes).toBeGreaterThan(r.minMinutes);
      }
    }
  });

  it('says "0 to 5 minutes" for the next patient when the doctor is free', () => {
    expect(estimateWait({ patientsAhead: 0, someoneInConsultation: false, minutesPerPatient: 10 })).toEqual({
      minMinutes: 0,
      maxMinutes: 5,
    });
  });

  it('counts a patient who is with the doctor as half a consultation', () => {
    const w = estimateWait({ patientsAhead: 0, someoneInConsultation: true, minutesPerPatient: 20 });
    expect(w).toEqual({ minMinutes: 5, maxMinutes: 15 }); // base 10 -> 7..13 -> 5..15
  });

  it('uses the clinic default until 3 consultations are finished, then the real average', () => {
    const min = 60000;
    expect(minutesPerPatient([], 10)).toBe(10);
    expect(minutesPerPatient([20 * min, 20 * min], 10)).toBe(10);
    expect(minutesPerPatient([20 * min, 20 * min, 20 * min], 10)).toBe(20);
    expect(minutesPerPatient([1000, 1000, 1000], 10)).toBe(2); // never below 2 minutes
    expect(minutesPerPatient([500 * min, 500 * min, 500 * min], 10)).toBe(60); // never above 60
  });
});

describe('estimatedWait on the public tracking page', () => {
  async function queueOf(n: number) {
    const c = await clinicWithStaff();
    const visits = [];
    for (let i = 0; i < n; i++) {
      const p = await newPatient(c.reception.token);
      visits.push((await createVisit(c.reception.token, p.id, c.doctor.id)).body.visit);
    }
    return { c, visits };
  }

  it('uses the clinic default minutes (10) when nothing has been finished yet', async () => {
    const { visits } = await queueOf(3);
    expect((await track(visits[0].trackingId)).body.estimatedWait).toEqual({ minMinutes: 0, maxMinutes: 5 });
    expect((await track(visits[1].trackingId)).body.estimatedWait).toEqual({ minMinutes: 5, maxMinutes: 15 });
    expect((await track(visits[2].trackingId)).body.estimatedWait).toEqual({ minMinutes: 10, maxMinutes: 30 });
  });

  it('follows the clinic setting defaultConsultMinutes', async () => {
    const { visits } = await queueOf(3);
    const first = await Visit.findById(visits[0].id);
    await Clinic.updateOne({ _id: first!.clinicId }, { $set: { 'settings.defaultConsultMinutes': 20 } });
    expect((await track(visits[2].trackingId)).body.estimatedWait).toEqual({ minMinutes: 25, maxMinutes: 55 });
  });

  it('switches to the real average after 3 finished consultations today', async () => {
    const { c, visits } = await queueOf(5);
    for (const v of visits.slice(0, 3)) {
      await setStatus(c.doctor.token, v.id, 'called');
      await setStatus(c.doctor.token, v.id, 'in_consultation');
      await setStatus(c.doctor.token, v.id, 'done');
    }
    // make those three consultations last 20 minutes each
    const start = new Date('2026-01-01T10:00:00Z');
    const end = new Date('2026-01-01T10:20:00Z');
    await Visit.updateMany({ status: 'done' }, { $set: { startedAt: start, completedAt: end } });

    // token 5 has token 4 ahead: 1 patient x 20 minutes
    const r = (await track(visits[4].trackingId)).body;
    expect(r.patientsAhead).toBe(1);
    expect(r.estimatedWait).toEqual({ minMinutes: 10, maxMinutes: 30 }); // base 20 -> 14..26 -> 10..30
  });

  it('is null when the token is not waiting any more', async () => {
    const { c, visits } = await queueOf(2);
    await setStatus(c.doctor.token, visits[0].id, 'called');
    await setStatus(c.doctor.token, visits[0].id, 'in_consultation');
    expect((await track(visits[0].trackingId)).body.estimatedWait).toBeNull();
    await setStatus(c.reception.token, visits[1].id, 'cancelled');
    expect((await track(visits[1].trackingId)).body.estimatedWait).toBeNull();
    await setStatus(c.doctor.token, visits[0].id, 'done');
    expect((await track(visits[0].trackingId)).body.estimatedWait).toBeNull();
  });

  it('counts a patient who is with the doctor as a half consultation', async () => {
    const { c, visits } = await queueOf(2);
    await setStatus(c.doctor.token, visits[0].id, 'called');
    await setStatus(c.doctor.token, visits[0].id, 'in_consultation');
    // token 2: 0 ahead in the queue, 1 with the doctor -> base 5 minutes -> 0..10
    const r = (await track(visits[1].trackingId)).body;
    expect(r.patientsAhead).toBe(0);
    expect(r.estimatedWait).toEqual({ minMinutes: 0, maxMinutes: 10 });
  });

  it('adds no personal data (only two numbers)', async () => {
    const { visits } = await queueOf(2);
    const w = (await track(visits[1].trackingId)).body.estimatedWait;
    expect(Object.keys(w).sort()).toEqual(['maxMinutes', 'minMinutes']);
  });
});
