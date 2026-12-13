import request from 'supertest';
import { Socket } from 'socket.io-client';
import { app } from '../src/app';
import { Counter } from '../src/models/Counter';
import { Patient } from '../src/models/Patient';
import { Visit } from '../src/models/Visit';
import { bearer, createStaff } from './helpers';
import { clinicWithStaff, createVisit, listVisits, newPatient, setStatus } from './phase2helpers';
import { collect, connectSocket, startSocketServer, stopSocketServer, until, wait } from './sockethelpers';

beforeEach(async () => {
  await Promise.all([Patient.createIndexes(), Counter.createIndexes(), Visit.createIndexes()]);
});

type Clinic = Awaited<ReturnType<typeof clinicWithStaff>>;

/** A patient and a token with the clinic's doctor. */
async function tokenFor(c: Clinic, doctorId = c.doctor.id) {
  const p = await newPatient(c.reception.token);
  const res = await createVisit(c.reception.token, p.id, doctorId);
  return { visitId: res.body.visit.id as string, patientId: p.id, trackingId: res.body.visit.trackingId as string };
}

const callNext = (token: string) => request(app).post('/api/doctor/call-next').set(bearer(token));
const saveNotes = (token: string, visitId: string, body: unknown) =>
  request(app).patch(`/api/visits/${visitId}/notes`).set(bearer(token)).send(body as object);
const history = (token: string, patientId: string) =>
  request(app).get(`/api/patients/${patientId}/history`).set(bearer(token));

describe('only doctors call, start and finish', () => {
  it('refuses receptionist and admin (403) for called, in_consultation and done', async () => {
    const c = await clinicWithStaff();
    const { visitId } = await tokenFor(c);

    for (const who of [c.reception.token, c.admin.token]) {
      expect((await setStatus(who, visitId, 'called')).status).toBe(403);
    }
    expect((await Visit.findById(visitId))?.status).toBe('waiting');

    await setStatus(c.doctor.token, visitId, 'called');
    for (const who of [c.reception.token, c.admin.token]) {
      expect((await setStatus(who, visitId, 'in_consultation')).status).toBe(403);
    }
    await setStatus(c.doctor.token, visitId, 'in_consultation');
    for (const who of [c.reception.token, c.admin.token]) {
      expect((await setStatus(who, visitId, 'done')).status).toBe(403);
    }
    expect((await Visit.findById(visitId))?.status).toBe('in_consultation');
  });

  it('still lets receptionist and admin cancel or mark no-show', async () => {
    const c = await clinicWithStaff();
    const a = await tokenFor(c);
    const b = await tokenFor(c);
    expect((await setStatus(c.reception.token, a.visitId, 'cancelled')).status).toBe(200);
    expect((await setStatus(c.admin.token, b.visitId, 'no_show')).status).toBe(200);
  });
});

describe('POST /api/doctor/call-next', () => {
  it('calls the lowest waiting token and sets calledAt', async () => {
    const c = await clinicWithStaff();
    await tokenFor(c);
    await tokenFor(c);

    const res = await callNext(c.doctor.token);
    expect(res.status).toBe(200);
    expect(res.body.visit).toMatchObject({ tokenNumber: 1, status: 'called' });
    expect(res.body.visit.calledAt).not.toBeNull();
    expect(res.body.visit.patient.name).toBeDefined();

    const second = await callNext(c.doctor.token);
    expect(second.body.visit.tokenNumber).toBe(2);
  });

  it('skips tokens that are cancelled, no-show or already called', async () => {
    const c = await clinicWithStaff();
    const t1 = await tokenFor(c);
    const t2 = await tokenFor(c);
    await tokenFor(c); // token 3
    await setStatus(c.reception.token, t1.visitId, 'cancelled');
    await setStatus(c.reception.token, t2.visitId, 'no_show');
    const res = await callNext(c.doctor.token);
    expect(res.body.visit.tokenNumber).toBe(3);
  });

  it('answers 404 when nobody is waiting', async () => {
    const c = await clinicWithStaff();
    const res = await callNext(c.doctor.token);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('No patients are waiting');
  });

  it('only touches the logged-in doctor\'s own queue', async () => {
    const c = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    const mine = await tokenFor(c);
    const theirs = await tokenFor(c, doctor2.id);

    const res = await callNext(c.doctor.token);
    expect(res.body.visit.id).toBe(mine.visitId);
    expect((await Visit.findById(theirs.visitId))?.status).toBe('waiting');
    // nothing left for doctor 1, even though doctor 2 still has a patient
    expect((await callNext(c.doctor.token)).status).toBe(404);
  });

  it('never calls yesterday\'s waiting tokens', async () => {
    const c = await clinicWithStaff();
    const { visitId } = await tokenFor(c);
    await Visit.updateOne({ _id: visitId }, { date: '2020-01-01' });
    expect((await callNext(c.doctor.token)).status).toBe(404);
  });

  it('two clicks at the same moment call two different patients', async () => {
    const c = await clinicWithStaff();
    await tokenFor(c);
    await tokenFor(c);
    const [a, b] = await Promise.all([callNext(c.doctor.token), callNext(c.doctor.token)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const numbers = [a.body.visit.tokenNumber, b.body.visit.tokenNumber].sort();
    expect(numbers).toEqual([1, 2]);
  });

  it('refuses admin and receptionist (403) and no token (401)', async () => {
    const c = await clinicWithStaff();
    await tokenFor(c);
    expect((await callNext(c.admin.token)).status).toBe(403);
    expect((await callNext(c.reception.token)).status).toBe(403);
    expect((await request(app).post('/api/doctor/call-next')).status).toBe(401);
    expect((await Visit.findOne({}))?.status).toBe('waiting');
  });

  it('never calls a token of another clinic', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    await tokenFor(a);
    expect((await callNext(b.doctor.token)).status).toBe(404);
    expect((await Visit.findOne({}))?.status).toBe('waiting');
  });
});

describe('PATCH /api/visits/:id/notes', () => {
  it('lets the visit\'s doctor save and clear notes; doctor and admin see them, receptionist does not', async () => {
    const c = await clinicWithStaff();
    const { visitId } = await tokenFor(c);

    const res = await saveNotes(c.doctor.token, visitId, { notes: 'Fever for 3 days. Paracetamol.' });
    expect(res.status).toBe(200);
    expect(res.body.visit.notes).toBe('Fever for 3 days. Paracetamol.');

    expect((await listVisits(c.doctor.token)).body.visits[0].notes).toBe('Fever for 3 days. Paracetamol.');
    expect((await listVisits(c.admin.token)).body.visits[0].notes).toBe('Fever for 3 days. Paracetamol.');
    const reception = await listVisits(c.reception.token);
    expect(reception.body.visits[0]).not.toHaveProperty('notes');
    expect(JSON.stringify(reception.body)).not.toContain('Paracetamol');

    expect((await saveNotes(c.doctor.token, visitId, { notes: '' })).body.visit.notes).toBe('');
  });

  it('refuses receptionist and admin (403) and no token (401)', async () => {
    const c = await clinicWithStaff();
    const { visitId } = await tokenFor(c);
    expect((await saveNotes(c.reception.token, visitId, { notes: 'x' })).status).toBe(403);
    expect((await saveNotes(c.admin.token, visitId, { notes: 'x' })).status).toBe(403);
    expect((await request(app).patch(`/api/visits/${visitId}/notes`).send({ notes: 'x' })).status).toBe(401);
    expect((await Visit.findById(visitId))?.notes).toBe('');
  });

  it('refuses another doctor (403) and another clinic (404)', async () => {
    const c = await clinicWithStaff();
    const other = await clinicWithStaff();
    const doctor2 = await createStaff(c.admin.token, 'doctor');
    const { visitId } = await tokenFor(c);
    expect((await saveNotes(doctor2.token, visitId, { notes: 'x' })).status).toBe(403);
    expect((await saveNotes(other.doctor.token, visitId, { notes: 'x' })).status).toBe(404);
    expect((await Visit.findById(visitId))?.notes).toBe('');
  });

  it('rejects bad input (400) and bad or unknown ids (404)', async () => {
    const c = await clinicWithStaff();
    const { visitId } = await tokenFor(c);
    expect((await saveNotes(c.doctor.token, visitId, {})).status).toBe(400);
    expect((await saveNotes(c.doctor.token, visitId, { notes: 123 })).status).toBe(400);
    expect((await saveNotes(c.doctor.token, visitId, { notes: 'a'.repeat(5001) })).status).toBe(400);
    expect((await saveNotes(c.doctor.token, visitId, { notes: 'a'.repeat(5000) })).status).toBe(200);
    expect((await saveNotes(c.doctor.token, 'abc', { notes: 'x' })).status).toBe(404);
    expect((await saveNotes(c.doctor.token, 'a'.repeat(24), { notes: 'x' })).status).toBe(404);
  });

  it('never shows notes on the public tracking page', async () => {
    const c = await clinicWithStaff();
    const { visitId, trackingId } = await tokenFor(c);
    await saveNotes(c.doctor.token, visitId, { notes: 'secret diagnosis' });
    const res = await request(app).get(`/api/public/track/${trackingId}`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('secret diagnosis');
    expect(Object.keys(res.body).sort()).toEqual(
      ['clinicAddress', 'clinicName', 'clinicPhone', 'doctorName', 'estimatedWait', 'lastUpdatedAt', 'nowServing', 'patientsAhead', 'status', 'tokenNumber'].sort()
    );
  });
});

describe('GET /api/patients/:id/history', () => {
  /** Makes the patient go through a whole visit and saves a note. */
  async function finishedVisit(c: Clinic, patientId: string, notes: string, doctorToken = c.doctor.token, doctorId = c.doctor.id) {
    const res = await createVisit(c.reception.token, patientId, doctorId);
    const id = res.body.visit.id as string;
    await setStatus(doctorToken, id, 'called');
    await setStatus(doctorToken, id, 'in_consultation');
    await saveNotes(doctorToken, id, { notes });
    await setStatus(doctorToken, id, 'done');
    return id;
  }

  it('shows finished visits with notes, newest first, to doctor and admin', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    const old = await finishedVisit(c, p.id, 'older visit');
    const recent = await finishedVisit(c, p.id, 'recent visit');
    await Visit.updateOne({ _id: old }, { date: '2026-01-01' });
    await Visit.updateOne({ _id: recent }, { date: '2026-06-01' });

    for (const who of [c.doctor.token, c.admin.token]) {
      const res = await history(who, p.id);
      expect(res.status).toBe(200);
      expect(res.body.history.map((h: { notes: string }) => h.notes)).toEqual(['recent visit', 'older visit']);
      expect(res.body.history[0].doctor.name).toBeDefined();
      expect(res.body.history[0].date).toBe('2026-06-01');
    }
  });

  it('leaves out visits that are not finished (waiting, called, in consultation, cancelled)', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    await finishedVisit(c, p.id, 'done one');
    const open = await createVisit(c.reception.token, p.id, c.doctor.id);
    const res = await history(c.doctor.token, p.id);
    expect(res.body.history).toHaveLength(1);

    await setStatus(c.reception.token, open.body.visit.id, 'cancelled');
    expect((await history(c.doctor.token, p.id)).body.history).toHaveLength(1);
  });

  it('returns an empty list for a patient with no finished visits', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    const res = await history(c.doctor.token, p.id);
    expect(res.status).toBe(200);
    expect(res.body.history).toEqual([]);
  });

  it('refuses the receptionist (403) and no token (401)', async () => {
    const c = await clinicWithStaff();
    const p = await newPatient(c.reception.token);
    await finishedVisit(c, p.id, 'private');
    const res = await history(c.reception.token, p.id);
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).not.toContain('private');
    expect((await request(app).get(`/api/patients/${p.id}/history`)).status).toBe(401);
  });

  it('never shows clinic A\'s history to clinic B, and rejects bad ids (404)', async () => {
    const a = await clinicWithStaff();
    const b = await clinicWithStaff();
    const p = await newPatient(a.reception.token);
    await finishedVisit(a, p.id, 'clinic A only');
    expect((await history(b.doctor.token, p.id)).status).toBe(404);
    expect((await history(b.admin.token, p.id)).status).toBe(404);
    expect((await history(a.doctor.token, 'abc')).status).toBe(404);
    expect((await history(a.doctor.token, 'a'.repeat(24))).status).toBe(404);
  });
});

describe('call-next and live updates', () => {
  let url: string;
  beforeAll(async () => {
    url = await startSocketServer();
  });
  afterAll(async () => {
    await stopSocketServer();
  });

  it('call-next tells staff (queue:updated) and the patient (visit:updated), notes do not', async () => {
    const c = await clinicWithStaff();
    const { visitId, trackingId } = await tokenFor(c);

    const staff: Socket = await connectSocket(url, { token: c.reception.token });
    const patient: Socket = await connectSocket(url, { trackingId });
    const queueEvents = collect<{ status: string }>(staff, 'queue:updated');
    const visitEvents = collect<{ status: string; patientsAhead: number }>(patient, 'visit:updated');

    await callNext(c.doctor.token);
    await until(queueEvents, 1);
    await until(visitEvents, 1);
    expect(queueEvents[0].status).toBe('called');
    expect(visitEvents[0].status).toBe('called');
    expect(visitEvents[0]).not.toHaveProperty('notes');

    await saveNotes(c.doctor.token, visitId, { notes: 'hello' });
    await wait(400);
    expect(queueEvents).toHaveLength(1);
    expect(visitEvents).toHaveLength(1);
  });

  it('patients still waiting hear about the new position after call-next', async () => {
    const c = await clinicWithStaff();
    await tokenFor(c);
    const second = await tokenFor(c);
    const waiting: Socket = await connectSocket(url, { trackingId: second.trackingId });
    const events = collect<{ patientsAhead: number }>(waiting, 'visit:updated');

    await callNext(c.doctor.token); // token 1 becomes "called": still ahead of token 2
    await until(events, 1);
    expect(events[events.length - 1].patientsAhead).toBe(1);
  });
});


describe('structured consultation records', () => {
  it('stores doctor-entered clinical details and prevents non-doctors or other doctors from changing them', async () => {
    const c = await clinicWithStaff();
    const { visitId } = await tokenFor(c);
    const body = {
      symptoms: ['Fever', 'Headache'], clinicalHistory: 'Symptoms started yesterday',
      diagnosis: ['Doctor-entered diagnosis'], examinationNotes: 'Examination findings',
      treatmentPlan: 'Doctor-entered plan', followUpDate: '2026-12-20',
      followUpInstructions: 'Return if symptoms worsen',
      vitals: { bloodPressure: '120/80', temperature: '37 C', pulse: '78', oxygenSaturation: '98%', height: '170 cm', weight: '68 kg' },
    };
    await setStatus(c.doctor.token, visitId, 'called');
    await setStatus(c.doctor.token, visitId, 'in_consultation');
    const saved = await request(app).patch(`/api/visits/${visitId}/consultation`).set(bearer(c.doctor.token)).send(body);
    expect(saved.status).toBe(200);
    expect(saved.body.visit.consultation).toMatchObject({ symptoms: body.symptoms, diagnosis: body.diagnosis, vitals: body.vitals });
    expect((await request(app).patch(`/api/visits/${visitId}/consultation`).set(bearer(c.reception.token)).send(body)).status).toBe(403);
    const secondDoctor = await createStaff(c.admin.token, 'doctor');
    expect((await request(app).patch(`/api/visits/${visitId}/consultation`).set(bearer(secondDoctor.token)).send(body)).status).toBe(403);
  });
});