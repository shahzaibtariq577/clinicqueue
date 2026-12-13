import { Socket } from 'socket.io-client';
import request from 'supertest';
import { app } from '../src/app';
import { bearer, createStaff } from './helpers';
import { clinicWithStaff, createVisit, newPatient, setStatus } from './phase2helpers';
import { collect, connectSocket, startSocketServer, stopSocketServer, until, wait } from './sockethelpers';

let url: string;
beforeAll(async () => {
  url = await startSocketServer();
});
afterAll(async () => {
  await stopSocketServer();
});

async function makeToken(c: Awaited<ReturnType<typeof clinicWithStaff>>) {
  const p = await newPatient(c.reception.token);
  const res = await createVisit(c.reception.token, p.id, c.doctor.id);
  return res.body.visit as { id: string; trackingId: string; tokenNumber: number };
}

describe('socket connection rules', () => {
  it('refuses a connection with no credentials', async () => {
    await expect(connectSocket(url, {})).rejects.toThrow('Unauthorized');
  });

  it('refuses a bad or garbage JWT', async () => {
    await expect(connectSocket(url, { token: 'not-a-jwt' })).rejects.toThrow('Unauthorized');
    await expect(connectSocket(url, { token: 12345 })).rejects.toThrow('Unauthorized');
  });

  it('refuses a bad JWT even if a valid trackingId is also sent', async () => {
    const c = await clinicWithStaff();
    const v = await makeToken(c);
    await expect(connectSocket(url, { token: 'bad', trackingId: v.trackingId })).rejects.toThrow('Unauthorized');
  });

  it('accepts a valid staff token', async () => {
    const c = await clinicWithStaff();
    const s = await connectSocket(url, { token: c.reception.token });
    expect(s.connected).toBe(true);
  });

  it('refuses a deactivated staff member', async () => {
    const c = await clinicWithStaff();
    const extra = await createStaff(c.admin.token, 'receptionist');
    await request(app).delete(`/api/users/${extra.id}`).set(bearer(c.admin.token)).expect(200);
    await expect(connectSocket(url, { token: extra.token })).rejects.toThrow('Unauthorized');
  });

  it('refuses an unknown or malformed trackingId', async () => {
    await expect(connectSocket(url, { trackingId: 'A'.repeat(22) })).rejects.toThrow('Unauthorized');
    await expect(connectSocket(url, { trackingId: 'short' })).rejects.toThrow('Unauthorized');
    await expect(connectSocket(url, { trackingId: { $ne: null } })).rejects.toThrow('Unauthorized');
  });

  it('accepts a real trackingId', async () => {
    const c = await clinicWithStaff();
    const v = await makeToken(c);
    const s = await connectSocket(url, { trackingId: v.trackingId });
    expect(s.connected).toBe(true);
  });
});

describe('staff events (queue:updated)', () => {
  it('staff get queue:updated when a token is created and when its status changes', async () => {
    const c = await clinicWithStaff();
    const s = await connectSocket(url, { token: c.reception.token });
    const events = collect<{ status: string }>(s, 'queue:updated');

    const v = await makeToken(c);
    await until(events, 1);
    expect(events[0].status).toBe('waiting');

    await setStatus(c.doctor.token, v.id, 'called');
    await until(events, 2);
    expect(events[1].status).toBe('called');
  });

  it('a client in clinic A never receives clinic B events', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    const sa = await connectSocket(url, { token: a.reception.token });
    const sb = await connectSocket(url, { token: b.reception.token });
    const eventsA = collect(sa, 'queue:updated');
    const eventsB = collect(sb, 'queue:updated');

    await makeToken(b);
    await until(eventsB, 1); // clinic B hears it
    await wait(400);
    expect(eventsA).toHaveLength(0); // clinic A does not
  });

  it('staff do not receive visit:updated events (those are for patients)', async () => {
    const c = await clinicWithStaff();
    const s = await connectSocket(url, { token: c.reception.token });
    const queue = collect(s, 'queue:updated');
    const visit = collect(s, 'visit:updated');
    await makeToken(c);
    await until(queue, 1);
    await wait(300);
    expect(visit).toHaveLength(0);
  });
});

describe('patient events (visit:updated)', () => {
  it('a patient gets live updates about their own token with only safe fields', async () => {
    const c = await clinicWithStaff();
    const v1 = await makeToken(c);
    const p1 = await connectSocket(url, { trackingId: v1.trackingId });
    const events = collect<Record<string, unknown>>(p1, 'visit:updated');

    await setStatus(c.doctor.token, v1.id, 'called');
    await until(events, 1);
    expect(events[0].status).toBe('called');
    expect(Object.keys(events[0]).sort()).toEqual(
      ['clinicAddress', 'clinicName', 'clinicPhone', 'doctorName', 'estimatedWait', 'lastUpdatedAt', 'nowServing', 'patientsAhead', 'status', 'tokenNumber'].sort()
    );
  });

  it('a patient joined to one visit does not receive another visit events', async () => {
    const c = await clinicWithStaff();
    const v1 = await makeToken(c);
    const v2 = await makeToken(c);
    // Patient 1 is AHEAD of patient 2 and is not affected by patient 2 being cancelled.
    const p1 = await connectSocket(url, { trackingId: v1.trackingId });
    const p2 = await connectSocket(url, { trackingId: v2.trackingId });
    const e1 = collect(p1, 'visit:updated');
    const e2 = collect(p2, 'visit:updated');

    await setStatus(c.reception.token, v2.id, 'cancelled');
    await until(e2, 1); // the cancelled patient is told
    // patient 1 is still waiting with the same doctor, so they ALSO get a refresh of "now serving",
    // but only about their own token:
    await wait(300);
    for (const ev of e1 as { tokenNumber: number }[]) expect(ev.tokenNumber).toBe(1);
    for (const ev of e2 as { tokenNumber: number }[]) expect(ev.tokenNumber).toBe(2);
  });

  it('patients behind are told when the queue moves (position changes)', async () => {
    const c = await clinicWithStaff();
    const v1 = await makeToken(c);
    const v2 = await makeToken(c);
    const v3 = await makeToken(c);
    const p3 = await connectSocket(url, { trackingId: v3.trackingId });
    const e3 = collect<{ patientsAhead: number; nowServing: number | null }>(p3, 'visit:updated');

    await setStatus(c.doctor.token, v1.id, 'called');
    await setStatus(c.doctor.token, v1.id, 'in_consultation');
    await setStatus(c.doctor.token, v1.id, 'done');
    await until(e3, 3);
    // after v1 finished: only v2 is ahead of v3
    expect(e3[e3.length - 1].patientsAhead).toBe(1);

    await setStatus(c.reception.token, v2.id, 'no_show');
    await until(e3, 4);
    expect(e3[e3.length - 1].patientsAhead).toBe(0);
  });

  it('a patient of clinic B never hears about clinic A', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    const va = await makeToken(a);
    const vb = await makeToken(b);
    const pb = await connectSocket(url, { trackingId: vb.trackingId });
    const eb = collect(pb, 'visit:updated');
    await setStatus(a.doctor.token, va.id, 'called');
    await wait(400);
    expect(eb).toHaveLength(0);
  });

  it('a patient cannot ask to join another room', async () => {
    const c = await clinicWithStaff();
    const v1 = await makeToken(c);
    const p: Socket = await connectSocket(url, { trackingId: v1.trackingId });
    const staffEvents = collect(p, 'queue:updated');
    p.emit('join', `clinic:${c.admin.clinicId}`); // nothing listens to this
    await makeToken(c);
    await wait(400);
    expect(staffEvents).toHaveLength(0);
  });
});