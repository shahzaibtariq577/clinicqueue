import request from 'supertest';
import { app } from '../src/app';

let counter = 0;

export async function registerClinic(overrides: Record<string, unknown> = {}) {
  counter++;
  const body = {
    clinicName: `Clinic ${counter}`,
    clinicPhone: '03211234567',
    clinicAddress: 'Faisalabad',
    adminName: 'Admin User',
    email: `admin${counter}@example.com`,
    password: 'password123',
    ...overrides,
  };
  const res = await request(app).post('/api/auth/register-clinic').send(body);
  return {
    res,
    token: res.body.token as string,
    clinicId: res.body.clinic?.id as string,
    email: body.email as string,
    password: body.password as string,
  };
}

export async function createStaff(
  adminToken: string,
  role: 'receptionist' | 'doctor',
  overrides: Record<string, unknown> = {}
) {
  counter++;
  const body = {
    name: `${role} ${counter}`,
    email: `${role}${counter}@example.com`,
    password: 'password123',
    role,
    ...overrides,
  };
  const created = await request(app)
    .post('/api/users')
    .set('Authorization', `Bearer ${adminToken}`)
    .send(body);
  const login = await request(app)
    .post('/api/auth/login')
    .send({ email: body.email, password: body.password });
  return {
    id: created.body.user?.id as string,
    token: login.body.token as string,
    email: body.email as string,
    password: body.password as string,
  };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
