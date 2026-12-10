import { Router } from 'express';
import * as controller from '../controllers/report.controller';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

// Reports are for the clinic admin only.
router.use(authenticate, requireRole('admin'));

router.get('/daily', asyncHandler(async (req, res) => controller.daily(req, res)));
router.get('/trend', asyncHandler(async (req, res) => controller.trend(req, res)));

export default router;
