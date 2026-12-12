import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { listAudit, listAuditQuerySchema } from '../services/audit.service';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

// The activity log is read-only and admin-only. clinicId always comes from the token.
router.use(authenticate, requireRole('admin'));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const parsed = listAuditQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(400, 'Invalid filter');
    res.json(await listAudit(req.auth!.clinicId, parsed.data));
  })
);

export default router;
