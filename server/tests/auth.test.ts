import jwt from 'jsonwebtoken';
import request from 'supertest';
import { app } from '../src/app';
import { User } from '../src/models/User';
import { bearer, registerClinic } from './helpers';

describe('health', () => {
  it('GET /api/health responds ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('POST /api/auth/register-clinic', () => {
  it('creates a clinic and an admin and returns a token', async () => {
    const { res } = await registerClinic();
    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.role).toBe('admin');
    expect(res.body.clinic.id).toEqual(expect.any(String));
  });

  it('puts userId, clinicId and role in the JWT', async () => {
    const { res } = await registerClinic();
    const decoded = jwt.decode(res.body.token) as Record<string, string>;
    expect(decoded.userId).toBe(res.body.user.id);
    expect(decoded.clinicId).toBe(res.body.clinic.id);
    expect(decoded.role).toBe('admin');
  });

  it('never returns the password or its hash', async () => {
    const { res } = await registerClinic();
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password123/);
  });

  it('stores a bcrypt hash, not the plain password', async () => {
    const { email } = await registerClinic();
    const user = await User.findOne({ email }).select('+passwordHash');
    expect(user!.passwordHash).not.toBe('password123');
    expect(user!.passwordHash.startsWith('$2')).toBe(true);
  });

  it('rejects a duplicate email with 409', async () => {
    const first = await registerClinic();
    const second = await registerClinic({ email: first.email });
    expect(second.res.status).toBe(409);
  });

  it('rejects invalid input with 400', async () => {
    const { res } = await registerClinic({ email: 'not-an-email', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Validation failed');
  });

  it('rejects missing fields with 400', async () => {
    const res = await request(app).post('/api/auth/register-clinic').send({});
    expect(res.status).toBe(400);
  });
});

describe('POST /api/auth/login', () => {
  it('logs in with correct credentials', async () => {
    const { email, password } = await registerClinic();
    const res = await request(app).post('/api/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
  });

  it('is case-insensitive on email', async () => {
    const { email, password } = await registerClinic();
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: email.toUpperCase(), password });
    expect(res.status).toBe(200);
  });

  it('rejects a wrong password with 401', async () => {
    const { email } = await registerClinic();
    const res = await request(app).post('/api/auth/login').send({ email, password: 'wrongpass1' });
    expect(res.status).toBe(401);
  });

  it('gives the same error for an unknown email as for a wrong password', async () => {
    const { email } = await registerClinic();
    const wrongPw = await request(app).post('/api/auth/login').send({ email, password: 'wrongpass1' });
    const unknown = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrongpass1' });
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrongPw.body);
  });
});

describe('GET /api/auth/me', () => {
  it('returns the current user and clinic', async () => {
    const { token, email } = await registerClinic();
    const res = await request(app).get('/api/auth/me').set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(email);
    expect(res.body.clinic.settings.defaultConsultMinutes).toBe(10);
  });

  it('rejects a request with no token', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('rejects a garbage token', async () => {
    const res = await request(app).get('/api/auth/me').set(bearer('not.a.token'));
    expect(res.status).toBe(401);
  });

  it('rejects a token signed with the wrong secret', async () => {
    const { res: reg } = await registerClinic();
    const forged = jwt.sign(
      { userId: reg.body.user.id, clinicId: reg.body.clinic.id, role: 'admin' },
      'some-other-secret'
    );
    const res = await request(app).get('/api/auth/me').set(bearer(forged));
    expect(res.status).toBe(401);
  });

  it('rejects an expired token', async () => {
    const { res: reg } = await registerClinic();
    const expired = jwt.sign(
      { userId: reg.body.user.id, clinicId: reg.body.clinic.id, role: 'admin' },
      process.env.JWT_SECRET as string,
      { expiresIn: -10 }
    );
    const res = await request(app).get('/api/auth/me').set(bearer(expired));
    expect(res.status).toBe(401);
  });
});
