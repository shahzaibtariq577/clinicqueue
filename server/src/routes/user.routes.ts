import { Router } from 'express';
import * as controller from '../controllers/user.controller';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { createUserSchema, updateUserSchema } from '../schemas/user.schema';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

// Everything here is admin-only.
router.use(authenticate, requireRole('admin'));

router.get('/', asyncHandler(async (req, res) => controller.list(req, res)));
router.post(
  '/',
  validate(createUserSchema),
  asyncHandler(async (req, res) => controller.create(req, res))
);
router.patch(
  '/:id',
  validate(updateUserSchema),
  asyncHandler(async (req, res) => controller.update(req, res))
);
router.delete('/:id', asyncHandler(async (req, res) => controller.deactivate(req, res)));

export default router;
