import request from 'supertest';
import { app } from '../src/app';
import { User } from '../src/models/User';
import { bearer, createStaff, registerClinic } from './helpers';

describe('Phase 1F management reports', () => {
  it('restricts clinic-wide management reports to admins', async () => {
    const admin = await registerClinic();
    const doctor = await createStaff(admin.token, 'doctor');
    expect((await request(app).get('/api/reports/management').set(bearer(admin.token))).status).toBe(200);
    expect((await request(app).get('/api/reports/management').set(bearer(doctor.token))).status).toBe(403);
    expect((await request(app).get('/api/reports/management/csv').set(bearer(admin.token))).status).toBe(200);
  });
});

describe('Phase 1F account security', () => {
  it('records the last login and invalidates old sessions after an admin password reset', async () => {
    const admin = await registerClinic();
    const staff = await createStaff(admin.token, 'receptionist');
    const oldLogin = await request(app).post('/api/auth/login').send({ email: staff.email, password: staff.password });
    expect(oldLogin.status).toBe(200);
    const oldToken = oldLogin.body.token as string;

    const userBefore = await User.findById(staff.id);
    expect(userBefore?.lastLoginAt).toBeInstanceOf(Date);

    const reset = await request(app).patch(`/api/users/${staff.id}`).set(bearer(admin.token)).send({ password: 'newpassword123' });
    expect(reset.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(bearer(oldToken))).status).toBe(401);

    const newLogin = await request(app).post('/api/auth/login').send({ email: staff.email, password: 'newpassword123' });
    expect(newLogin.status).toBe(200);
  });
});

describe('Phase 1F clinic preferences', () => {
  it('saves document branding, currency, time zone, booking window and notification preferences', async () => {
    const admin = await registerClinic();
    const response = await request(app).patch('/api/clinic/settings').set(bearer(admin.token)).send({
      logoUrl: 'https://example.com/logo.png', currency: 'PKR', timezone: 'Asia/Karachi', appointmentLeadDays: 21,
      receiptFooter: 'Thank you for visiting.', prescriptionFooter: 'Follow up as advised.',
      notifications: { appointmentReminders: false, paymentAlerts: true, queueUpdates: true },
    });
    expect(response.status).toBe(200);
    expect(response.body.clinic.settings.appointmentLeadDays).toBe(21);
    expect(response.body.clinic.settings.notifications.appointmentReminders).toBe(false);
  });
});
