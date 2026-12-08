import { Router } from 'express';
import * as controller from '../controllers/doctor.controller';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.get(
  '/',
  authenticate,
  requireRole('admin', 'receptionist'),
  asyncHandler(async (req, res) => controller.list(req, res))
);

export default router;
