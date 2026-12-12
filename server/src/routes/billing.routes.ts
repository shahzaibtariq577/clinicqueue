import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { NEW_PAY_METHODS } from '../models/Bill';
import * as billing from '../services/billing.service';
import { buildReceiptPdf, buildReportPdf } from '../services/billingPdf';
import * as reports from '../services/billingReport.service';
import { rangeQuerySchema, resolveRange } from '../utils/billingRange';
import { Bill } from '../models/Bill';
import { Clinic } from '../models/Clinic';
import { User } from '../models/User';
import { diffFields, recordAudit } from '../services/audit.service';
import { AppError } from '../utils/AppError';
import { notifyVisitChanged } from '../sockets/emit';
import { asyncHandler } from '../utils/asyncHandler';

const collectSchema = z.object({
  visitId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid visit'),
  discount: z.number().int().min(0).max(1_000_000).default(0),
  method: z.enum(NEW_PAY_METHODS),
  proof: z.string().max(900_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, 'Invalid screenshot').optional(),
});

const router = Router();
router.use(authenticate, requireRole('admin', 'receptionist'));

router.get('/today', asyncHandler(async (req, res) => {
  res.json(await billing.today(req.auth!.clinicId));
}));

router.post('/', validate(collectSchema), asyncHandler(async (req, res) => {
  const visit = await billing.collect(req.auth!.clinicId, req.auth!.userId, req.body);
  const bill = await Bill.findOne({ clinicId: req.auth!.clinicId, visitId: visit._id }).select('receiptNumber amount discount method').lean();
  await recordAudit(req.auth!, {
    action: 'payment.collect',
    entityType: 'payment',
    entityId: String(visit._id),
    entityLabel: bill ? `Receipt #${bill.receiptNumber}` : 'Payment',
    changes: bill
      ? [
          { field: 'amount', from: null, to: bill.amount },
          { field: 'discount', from: null, to: bill.discount },
          { field: 'method', from: null, to: bill.method },
        ]
      : [],
  });
  await notifyVisitChanged(visit); // tell the doctor screen and tracking links at once
  res.status(201).json(await billing.today(req.auth!.clinicId));
}));

// ---------- Financial reports: admin only ----------
// The date filter comes from the query string (?range=this_month, or ?range=custom&from=...&to=...).
function readRange(query: unknown) {
  const parsed = rangeQuerySchema.safeParse(query);
  if (!parsed.success) throw new AppError(400, 'Invalid date filter');
  return resolveRange(parsed.data);
}

router.get('/summary', requireRole('admin'), asyncHandler(async (req, res) => {
  res.json(await reports.getSummary(req.auth!.clinicId, readRange(req.query)));
}));

router.get('/payments', requireRole('admin'), asyncHandler(async (req, res) => {
  const range = readRange(req.query);
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
  res.json(await reports.getPayments(req.auth!.clinicId, range, page, 25, String(req.query.q ?? '').slice(0, 60)));
}));

router.get('/export.csv', requireRole('admin'), asyncHandler(async (req, res) => {
  const { csv, fileName } = await reports.buildCsv(req.auth!.clinicId, readRange(req.query));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.send(csv);
}));

router.get('/report.pdf', requireRole('admin'), asyncHandler(async (req, res) => {
  const { clinicId } = req.auth!;
  const range = readRange(req.query);
  const [records, clinic] = await Promise.all([reports.loadPayments(clinicId, range), Clinic.findById(clinicId)]);
  const pdf = buildReportPdf({
    clinic: { name: clinic?.name ?? '', phone: clinic?.phone ?? '', address: clinic?.address ?? '' },
    range,
    summary: reports.summarizePayments(records),
    records,
  });
  const safeName = (clinic?.name ?? '').replace(/[^A-Za-z0-9]/g, '') || 'Clinic';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}_Billing_Report_${range.fileLabel}.pdf"`);
  res.send(pdf);
}));

// ---------- Receipts: admin and receptionist (read only) ----------
const receiptNumber = (raw: string) => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new AppError(404, 'Receipt not found');
  return n;
};

router.get('/receipts/:number', asyncHandler(async (req, res) => {
  res.json(await reports.getReceipt(req.auth!.clinicId, receiptNumber(req.params.number)));
}));

router.get('/receipts/:number/pdf', asyncHandler(async (req, res) => {
  const receipt = await reports.getReceipt(req.auth!.clinicId, receiptNumber(req.params.number));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="Receipt_${receipt.receipt}.pdf"`);
  res.send(buildReceiptPdf(receipt));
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
  // (the id was already checked with isId above)
  const doctor = await User.findOne({ _id: req.params.id, clinicId: req.auth!.clinicId, role: 'doctor' }).select('name fee').lean();
  await billing.setDoctorFee(req.auth!.clinicId, req.params.id, req.body.fee);
  await recordAudit(req.auth!, {
    action: 'doctor.fee_update',
    entityType: 'user',
    entityId: req.params.id,
    entityLabel: doctor?.name,
    changes: diffFields({ fee: doctor?.fee }, { fee: req.body.fee }, ['fee']),
  });
  res.json({ ok: true });
}));

export default router;
