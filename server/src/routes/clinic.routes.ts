import { Router } from 'express';
import * as controller from '../controllers/clinic.controller';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { updateClinicSettingsSchema } from '../schemas/clinic.schema';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.use(authenticate);

// Every staff member can read their own clinic's settings (fee and hours are needed on other screens).
router.get('/settings', asyncHandler(async (req, res) => controller.getSettings(req, res)));

// Only the admin can change them.
router.patch(
  '/settings',
  requireRole('admin'),
  validate(updateClinicSettingsSchema),
  asyncHandler(async (req, res) => controller.updateSettings(req, res))
);

export default router;
