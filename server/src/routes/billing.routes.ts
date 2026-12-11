import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { PAY_METHODS } from '../models/Bill';
import * as billing from '../services/billing.service';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';

const collectSchema = z.object({
  visitId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid visit'),
  discount: z.number().int().min(0).max(1_000_000).default(0),
  method: z.enum(PAY_METHODS),
  proof: z.string().max(900_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, 'Invalid screenshot').optional(),
});

const router = Router();
router.use(authenticate, requireRole('admin', 'receptionist'));

router.get('/today', asyncHandler(async (req, res) => {
  res.json(await billing.today(req.auth!.clinicId));
}));

router.post('/', validate(collectSchema), asyncHandler(async (req, res) => {
  await billing.collect(req.auth!.clinicId, req.auth!.userId, req.body);
  res.status(201).json(await billing.today(req.auth!.clinicId));
}));

const isId = (id: string) => /^[a-f\d]{24}$/i.test(id);
const feeSchema = z.object({ fee: z.number().int().min(1).max(1_000_000).nullable() });

router.get('/proof/:visitId', asyncHandler(async (req, res) => {
  if (!isId(req.params.visitId)) throw new AppError(400, 'Invalid visit');
  res.json({ proof: await billing.proof(req.auth!.clinicId, req.params.visitId) });
}));

// Only the admin sets doctor fees.
router.get('/doctor-fees', requireRole('admin'), asyncHandler(async (req, res) => {
  res.json({ doctors: await billing.doctorFees(req.auth!.clinicId) });
}));

router.patch('/doctor-fees/:id', requireRole('admin'), validate(feeSchema), asyncHandler(async (req, res) => {
  if (!isId(req.params.id)) throw new AppError(400, 'Invalid doctor');
  await billing.setDoctorFee(req.auth!.clinicId, req.params.id, req.body.fee);
  res.json({ ok: true });
}));

export default router;
