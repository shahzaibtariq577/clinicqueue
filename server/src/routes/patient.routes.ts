import { Router } from 'express';
import * as controller from '../controllers/patient.controller';
import * as appointmentController from '../controllers/appointment.controller';
import * as historyController from '../controllers/history.controller';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { createPatientSchema, updatePatientSchema } from '../schemas/patient.schema';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.use(authenticate);

// Everyone on staff may read patients. Only admin and receptionist may change them.
router.get('/', asyncHandler(async (req, res) => controller.list(req, res)));
// The full patient list as a CSV file. It has every name and phone, so the doctor cannot get it.
// (It must stay above '/:id'.)
router.get('/export/csv', requireRole('admin', 'receptionist'), asyncHandler(async (req, res) => controller.exportCsv(req, res)));
router.get('/:id', asyncHandler(async (req, res) => controller.get(req, res)));
// A patient's earlier finished visits and notes: doctor and admin only (the receptionist never sees notes).
router.get(
  '/:id/history',
  requireRole('admin', 'doctor'),
  asyncHandler(async (req, res) => historyController.get(req, res))
);
// A patient's appointments (date, doctor, status, token): admin and receptionist, the same people who manage appointments.
router.get(
  '/:id/appointments',
  requireRole('admin', 'receptionist'),
  asyncHandler(async (req, res) => appointmentController.listForPatient(req, res))
);
router.post(
  '/',
  requireRole('admin', 'receptionist'),
  validate(createPatientSchema),
  asyncHandler(async (req, res) => controller.create(req, res))
);
router.patch(
  '/:id',
  requireRole('admin', 'receptionist'),
  validate(updatePatientSchema),
  asyncHandler(async (req, res) => controller.update(req, res))
);

export default router;
