import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import * as controller from '../controllers/public.controller';
import { asyncHandler } from '../utils/asyncHandler';

// Public (no login), so it is rate limited per IP.
const publicLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  message: { error: 'Too many requests, please try again later' },
});

const router = Router();

router.get('/display/:clinicId', publicLimiter, asyncHandler(async (req, res) => controller.display(req, res)));

router.get(
  '/track/:trackingId',
  publicLimiter,
  asyncHandler(async (req, res) => controller.track(req, res))
);

export default router;
