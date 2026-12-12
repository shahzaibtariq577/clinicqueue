import { Router } from 'express';
import * as controller from '../controllers/appointment.controller';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { createAppointmentSchema, rescheduleSchema, scheduleSchema, waitingSchema } from '../schemas/appointment.schema';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.use(authenticate, requireRole('admin', 'receptionist'));

router.get('/', asyncHandler(async (req, res) => controller.list(req, res)));
router.post('/', validate(createAppointmentSchema), asyncHandler(async (req, res) => controller.book(req, res)));
router.get('/waiting', asyncHandler(async (req, res) => controller.listWaiting(req, res)));
router.post('/waiting', validate(waitingSchema), asyncHandler(async (req, res) => controller.addWaiting(req, res)));
router.patch('/waiting/:id/remove', asyncHandler(async (req, res) => controller.removeWaiting(req, res)));
router.get('/schedule/:doctorId', asyncHandler(async (req, res) => controller.getSchedule(req, res)));
router.put('/schedule/:doctorId', requireRole('admin'), validate(scheduleSchema), asyncHandler(async (req, res) => controller.saveSchedule(req, res)));
router.get('/slots', asyncHandler(async (req, res) => controller.slots(req, res)));
router.patch('/:id/reschedule', validate(rescheduleSchema), asyncHandler(async (req, res) => controller.reschedule(req, res)));
router.patch('/:id/cancel', asyncHandler(async (req, res) => controller.cancel(req, res)));
router.post('/:id/check-in', asyncHandler(async (req, res) => controller.checkIn(req, res)));

export default router;
