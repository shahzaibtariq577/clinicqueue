import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { savePrescriptionSchema } from '../schemas/prescription.schema';
import { recordAudit } from '../services/audit.service';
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
  const saved = await prescriptions.save(req.auth!, req.params.visitId, req.body);
  // Only the fact that it was saved is logged, never the medicines or advice.
  await recordAudit(req.auth!, { action: 'prescription.save', entityType: 'prescription', entityId: saved.visitId, entityLabel: `Token #${saved.tokenNumber}` });
  res.json(saved);
}));

export default router;
