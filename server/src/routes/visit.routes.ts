import { Router } from 'express';
import * as controller from '../controllers/visit.controller';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { changeStatusSchema, createVisitSchema, priorityVisitSchema, reorderVisitSchema, transferVisitSchema, updateNotesSchema } from '../schemas/visit.schema';
import { saveConsultationSchema } from '../schemas/consultation.schema';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.use(authenticate);

router.get('/', asyncHandler(async (req, res) => controller.list(req, res)));
router.post(
  '/',
  requireRole('admin', 'receptionist'),
  validate(createVisitSchema),
  asyncHandler(async (req, res) => controller.create(req, res))
);
// Who may do which change is checked inside the service (it depends on the new status).
router.patch(
  '/:id/status',
  validate(changeStatusSchema),
  asyncHandler(async (req, res) => controller.changeStatus(req, res))
);
// Queue history is scoped to the clinic; doctors may read only their own visits.
router.get('/:id/history', asyncHandler(async (req, res) => controller.history(req, res)));

// Reception staff can reorder, transfer and assign operational priority.
router.patch('/:id/reorder', requireRole('admin', 'receptionist'), validate(reorderVisitSchema), asyncHandler(async (req, res) => controller.reorder(req, res)));
router.patch('/:id/transfer', requireRole('admin', 'receptionist'), validate(transferVisitSchema), asyncHandler(async (req, res) => controller.transfer(req, res)));
router.patch('/:id/priority', requireRole('admin', 'receptionist'), validate(priorityVisitSchema), asyncHandler(async (req, res) => controller.priority(req, res)));

// Structured consultation data is medical information and doctor-only.
router.patch('/:id/consultation', requireRole('doctor'), validate(saveConsultationSchema), asyncHandler(async (req, res) => controller.updateConsultation(req, res)));

// Medical notes: doctor only (and only on their own patients: checked in the service).
router.patch(
  '/:id/notes',
  requireRole('doctor'),
  validate(updateNotesSchema),
  asyncHandler(async (req, res) => controller.updateNotes(req, res))
);

export default router;
