import { Router } from 'express';
import * as controller from '../controllers/doctorScreen.controller';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.use(authenticate, requireRole('doctor'));

// Calls the logged-in doctor's next waiting token (lowest number first).
router.post('/call-next', asyncHandler(async (req, res) => controller.callNext(req, res)));

export default router;
