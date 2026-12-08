import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import * as controller from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { loginSchema, registerClinicSchema } from '../schemas/auth.schema';
import { asyncHandler } from '../utils/asyncHandler';

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  message: { error: 'Too many attempts, please try again later' },
});

const router = Router();

router.post(
  '/register-clinic',
  authLimiter,
  validate(registerClinicSchema),
  asyncHandler(async (req, res) => controller.registerClinic(req, res))
);
router.post(
  '/login',
  authLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => controller.login(req, res))
);
router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => controller.me(req, res))
);

export default router;
