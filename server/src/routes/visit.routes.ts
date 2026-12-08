import { Router } from 'express';
import * as controller from '../controllers/visit.controller';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { changeStatusSchema, createVisitSchema } from '../schemas/visit.schema';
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

export default router;
