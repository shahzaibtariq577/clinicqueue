import request from 'supertest';
import { app } from '../src/app';
import { bearer } from './helpers';
import { clinicWithStaff, createUnpaidVisit, listVisits, newPatient } from './phase2helpers';

describe('Unpaid patient: tracking link matches the doctor queue', () => {
  it('asks for payment first, then joins the queue after paying', async () => {
    const s = await clinicWithStaff();
    const patient = await newPatient(s.reception.token);
    const created = await createUnpaidVisit(s.reception.token, patient.id, s.doctor.id);
    const { id, trackingId } = created.body.visit;
    const track = () => request(app).get(`/api/public/track/${trackingId}`);

    expect((await track()).body.paymentPending).toBe(true);
    expect((await listVisits(s.doctor.token)).body.visits).toHaveLength(0);

    await request(app).patch('/api/users/' + s.doctor.id).set(bearer(s.admin.token)).send({ fee: 500 });
    const paid = await request(app).post('/api/billing').set(bearer(s.reception.token)).send({ visitId: id, method: 'cash' });
    expect(paid.status).toBe(201);

    expect((await track()).body.paymentPending).toBeUndefined();
    expect((await listVisits(s.doctor.token)).body.visits).toHaveLength(1);
  });
});
