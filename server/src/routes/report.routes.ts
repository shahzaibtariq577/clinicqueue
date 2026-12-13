import { Router } from 'express';
import * as controller from '../controllers/report.controller';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.use(authenticate);

// The daily report is open to every role, but what each role gets is limited in the service
// (receptionist: today only, doctor: own numbers only).
router.get('/daily', requireRole('admin', 'receptionist', 'doctor'), asyncHandler(async (req, res) => controller.daily(req, res)));

// Same limits as /daily, as a CSV file.
router.get('/daily/csv', requireRole('admin', 'receptionist', 'doctor'), asyncHandler(async (req, res) => controller.dailyCsv(req, res)));

// Clinic-wide management metrics are admin-only.
router.get('/management', requireRole('admin'), asyncHandler(async (req, res) => controller.management(req, res)));
router.get('/management/csv', requireRole('admin'), asyncHandler(async (req, res) => controller.managementCsv(req, res)));

// The chart is for the clinic admin only.
router.get('/trend', requireRole('admin'), asyncHandler(async (req, res) => controller.trend(req, res)));

export default router;
