import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { savePrescriptionSchema } from '../schemas/prescription.schema';
import * as prescriptions from '../services/prescription.service';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

// Medical data: the receptionist never sees it. clinicId always comes from the token.
router.use(authenticate, requireRole('admin', 'doctor'));

router.get('/visit/:visitId', asyncHandler(async (req, res) => {
  res.json(await prescriptions.get(req.auth!, req.params.visitId));
}));

// Only the visit's own doctor may write (checked again in the service).
router.put('/visit/:visitId', requireRole('doctor'), validate(savePrescriptionSchema), asyncHandler(async (req, res) => {
  res.json(await prescriptions.save(req.auth!, req.params.visitId, req.body));
}));

export default router;
