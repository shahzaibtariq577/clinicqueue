import { Router } from 'express';
import auditRoutes from './audit.routes';
import appointmentRoutes from './appointment.routes';
import authRoutes from './auth.routes';
import billingRoutes from './billing.routes';
import clinicRoutes from './clinic.routes';
import doctorRoutes from './doctor.routes';
import doctorScreenRoutes from './doctorScreen.routes';
import patientRoutes from './patient.routes';
import prescriptionRoutes from './prescription.routes';
import publicRoutes from './public.routes';
import reportRoutes from './report.routes';
import userRoutes from './user.routes';
import visitRoutes from './visit.routes';

const router = Router();

router.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});
router.use('/appointments', appointmentRoutes);
router.use('/audit-logs', auditRoutes);
router.use('/auth', authRoutes);
router.use('/billing', billingRoutes);
router.use('/users', userRoutes);
router.use('/clinic', clinicRoutes);
router.use('/doctors', doctorRoutes);
router.use('/doctor', doctorScreenRoutes);
router.use('/patients', patientRoutes);
router.use('/prescriptions', prescriptionRoutes);
router.use('/visits', visitRoutes);
router.use('/public', publicRoutes);
router.use('/reports', reportRoutes);

export default router;
