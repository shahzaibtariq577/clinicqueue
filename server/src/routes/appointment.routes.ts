import { Router } from 'express';
import * as controller from '../controllers/appointment.controller';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { createAppointmentSchema } from '../schemas/appointment.schema';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.use(authenticate, requireRole('admin', 'receptionist'));

router.get('/', asyncHandler(async (req, res) => controller.list(req, res)));
router.post('/', validate(createAppointmentSchema), asyncHandler(async (req, res) => controller.book(req, res)));
router.patch('/:id/cancel', asyncHandler(async (req, res) => controller.cancel(req, res)));
router.post('/:id/check-in', asyncHandler(async (req, res) => controller.checkIn(req, res)));

export default router;
