import request from 'supertest';
import { app } from '../src/app';
import { bearer, createStaff, registerClinic } from './helpers';

describe('role access on /api/users', () => {
  it('admin can list users', async () => {
    const admin = await registerClinic();
    const res = await request(app).get('/api/users').set(bearer(admin.token));
    expect(res.status).toBe(200);
    expect(res.body.users).toHaveLength(1);
  });

  it.each(['receptionist', 'doctor'] as const)('%s gets 403 on GET /api/users', async (role) => {
    const admin = await registerClinic();
    const staff = await createStaff(admin.token, role);
    const res = await request(app).get('/api/users').set(bearer(staff.token));
    expect(res.status).toBe(403);
  });

  it.each(['receptionist', 'doctor'] as const)('%s gets 403 on POST /api/users', async (role) => {
    const admin = await registerClinic();
    const staff = await createStaff(admin.token, role);
    const res = await request(app)
      .post('/api/users')
      .set(bearer(staff.token))
      .send({ name: 'Sneaky', email: 'sneaky@example.com', password: 'password123', role: 'doctor' });
    expect(res.status).toBe(403);
  });

  it.each(['receptionist', 'doctor'] as const)('%s gets 403 on PATCH and DELETE', async (role) => {
    const admin = await registerClinic();
    const staff = await createStaff(admin.token, role);
    const patch = await request(app)
      .patch(`/api/users/${staff.id}`)
      .set(bearer(staff.token))
      .send({ name: 'New Name' });
    const del = await request(app).delete(`/api/users/${staff.id}`).set(bearer(staff.token));
    expect(patch.status).toBe(403);
    expect(del.status).toBe(403);
  });

  it('unauthenticated requests get 401', async () => {
    const res = await request(app).get('/api/users');
    expect(res.status).toBe(401);
  });
});

describe('user management (admin)', () => {
  it('creates a doctor with speciality', async () => {
    const admin = await registerClinic();
    const res = await request(app)
      .post('/api/users')
      .set(bearer(admin.token))
      .send({
        name: 'Dr. Ali',
        email: 'ali@example.com',
        password: 'password123',
        role: 'doctor',
        speciality: 'General Physician',
      });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('doctor');
    expect(res.body.user.speciality).toBe('General Physician');
    expect(res.body.user.clinicId).toBe(admin.clinicId);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/);
  });

  it('cannot create another admin', async () => {
    const admin = await registerClinic();
    const res = await request(app)
      .post('/api/users')
      .set(bearer(admin.token))
      .send({ name: 'Second Admin', email: 'a2@example.com', password: 'password123', role: 'admin' });
    expect(res.status).toBe(400);
  });

  it('ignores a clinicId supplied in the body', async () => {
    const admin = await registerClinic();
    const other = await registerClinic();
    const res = await request(app)
      .post('/api/users')
      .set(bearer(admin.token))
      .send({
        name: 'Rita',
        email: 'rita@example.com',
        password: 'password123',
        role: 'receptionist',
        clinicId: other.clinicId,
      });
    expect(res.status).toBe(201);
    expect(res.body.user.clinicId).toBe(admin.clinicId);
  });

  it('rejects a duplicate email with 409', async () => {
    const admin = await registerClinic();
    const res = await request(app)
      .post('/api/users')
      .set(bearer(admin.token))
      .send({ name: 'Dup', email: admin.email, password: 'password123', role: 'doctor' });
    expect(res.status).toBe(409);
  });

  it('the new staff member can log in with their own role', async () => {
    const admin = await registerClinic();
    const doc = await createStaff(admin.token, 'doctor');
    const me = await request(app).get('/api/auth/me').set(bearer(doc.token));
    expect(me.status).toBe(200);
    expect(me.body.user.role).toBe('doctor');
  });

  it('updates name and speciality', async () => {
    const admin = await registerClinic();
    const doc = await createStaff(admin.token, 'doctor');
    const res = await request(app)
      .patch(`/api/users/${doc.id}`)
      .set(bearer(admin.token))
      .send({ name: 'Dr. Updated', speciality: 'Pediatrics' });
    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe('Dr. Updated');
    expect(res.body.user.speciality).toBe('Pediatrics');
  });

  it('resets a password', async () => {
    const admin = await registerClinic();
    const rec = await createStaff(admin.token, 'receptionist');
    await request(app)
      .patch(`/api/users/${rec.id}`)
      .set(bearer(admin.token))
      .send({ password: 'brandnewpass1' });
    const oldLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: rec.email, password: rec.password });
    const newLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: rec.email, password: 'brandnewpass1' });
    expect(oldLogin.status).toBe(401);
    expect(newLogin.status).toBe(200);
  });

  it('rejects an empty update with 400', async () => {
    const admin = await registerClinic();
    const doc = await createStaff(admin.token, 'doctor');
    const res = await request(app)
      .patch(`/api/users/${doc.id}`)
      .set(bearer(admin.token))
      .send({});
    expect(res.status).toBe(400);
  });

  it('returns 404 for a malformed user id', async () => {
    const admin = await registerClinic();
    const res = await request(app)
      .patch('/api/users/not-an-id')
      .set(bearer(admin.token))
      .send({ name: 'Whatever' });
    expect(res.status).toBe(404);
  });
});

describe('deactivation', () => {
  it('a deactivated user can no longer log in', async () => {
    const admin = await registerClinic();
    const rec = await createStaff(admin.token, 'receptionist');
    const del = await request(app).delete(`/api/users/${rec.id}`).set(bearer(admin.token));
    expect(del.status).toBe(200);
    expect(del.body.user.isActive).toBe(false);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: rec.email, password: rec.password });
    expect(login.status).toBe(401);
  });

  it('an existing token stops working immediately after deactivation', async () => {
    const admin = await registerClinic();
    const rec = await createStaff(admin.token, 'receptionist');
    await request(app).delete(`/api/users/${rec.id}`).set(bearer(admin.token));
    const res = await request(app).get('/api/auth/me').set(bearer(rec.token));
    expect(res.status).toBe(401);
  });

  it('an admin cannot deactivate their own account', async () => {
    const admin = await registerClinic();
    const me = await request(app).get('/api/auth/me').set(bearer(admin.token));
    const res = await request(app)
      .delete(`/api/users/${me.body.user.id}`)
      .set(bearer(admin.token));
    expect(res.status).toBe(400);
  });
});

describe('clinic isolation', () => {
  it('clinic B admin does not see clinic A users in the list', async () => {
    const a = await registerClinic();
    await createStaff(a.token, 'doctor');
    const b = await registerClinic();
    const res = await request(app).get('/api/users').set(bearer(b.token));
    expect(res.body.users).toHaveLength(1);
    expect(res.body.users[0].clinicId).toBe(b.clinicId);
  });

  it('clinic B admin cannot update clinic A users', async () => {
    const a = await registerClinic();
    const doc = await createStaff(a.token, 'doctor');
    const b = await registerClinic();
    const res = await request(app)
      .patch(`/api/users/${doc.id}`)
      .set(bearer(b.token))
      .send({ name: 'Hacked' });
    expect(res.status).toBe(404);

    const list = await request(app).get('/api/users').set(bearer(a.token));
    expect(list.body.users.some((u: { name: string }) => u.name === 'Hacked')).toBe(false);
  });

  it('clinic B admin cannot deactivate clinic A users', async () => {
    const a = await registerClinic();
    const rec = await createStaff(a.token, 'receptionist');
    const b = await registerClinic();
    const res = await request(app).delete(`/api/users/${rec.id}`).set(bearer(b.token));
    expect(res.status).toBe(404);

    const me = await request(app).get('/api/auth/me').set(bearer(rec.token));
    expect(me.status).toBe(200);
  });

  it('/me never leaks another clinic', async () => {
    const a = await registerClinic();
    const b = await registerClinic();
    const resA = await request(app).get('/api/auth/me').set(bearer(a.token));
    const resB = await request(app).get('/api/auth/me').set(bearer(b.token));
    expect(resA.body.clinic.id).toBe(a.clinicId);
    expect(resB.body.clinic.id).toBe(b.clinicId);
    expect(resA.body.clinic.id).not.toBe(resB.body.clinic.id);
  });
});
