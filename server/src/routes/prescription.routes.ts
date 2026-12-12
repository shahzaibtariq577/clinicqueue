import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { Medicine } from '../models/Medicine';
import { saveMedicineSchema } from '../schemas/medicine.schema';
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

// Reusable clinic-specific catalogue. Only doctors can view or add entries.
router.get('/catalogue', requireRole('doctor'), asyncHandler(async (req, res) => {
  const medicines = await Medicine.find({ clinicId: req.auth!.clinicId }).sort({ name: 1 }).limit(500);
  res.json({ medicines: medicines.map((m) => ({ id: m.id, name: m.name, dosageForm: m.dosageForm, route: m.route })) });
}));
router.post('/catalogue', requireRole('doctor'), validate(saveMedicineSchema), asyncHandler(async (req, res) => {
  const { name, dosageForm, route } = req.body;
  const existing = await Medicine.findOne({ clinicId: req.auth!.clinicId, name });
  let medicine;
  if (existing) {
    existing.set({ name, dosageForm, route });
    medicine = await existing.save();
  } else {
    medicine = await Medicine.create({ clinicId: req.auth!.clinicId, name, dosageForm, route });
  }
  res.status(201).json({ medicine: { id: medicine.id, name: medicine.name, dosageForm: medicine.dosageForm, route: medicine.route } });
}));

// Only the visit's own doctor may write (checked again in the service).
router.put('/visit/:visitId', requireRole('doctor'), validate(savePrescriptionSchema), asyncHandler(async (req, res) => {
  const saved = await prescriptions.save(req.auth!, req.params.visitId, req.body);
  // Only the fact that it was saved is logged, never the medicines or advice.
  await recordAudit(req.auth!, { action: 'prescription.save', entityType: 'prescription', entityId: saved.visitId, entityLabel: `Token #${saved.tokenNumber}` });
  res.json(saved);
}));

export default router;
