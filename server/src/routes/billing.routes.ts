import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/role';
import { validate } from '../middleware/validate';
import { NEW_PAY_METHODS, PAY_METHODS } from '../models/Bill';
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
import * as financial from '../services/financial.service';
import { todayString } from '../utils/date';
import { asyncHandler } from '../utils/asyncHandler';
import { toCsv } from '../utils/csv';

const collectSchema = z.object({
  visitId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid visit'),
  discount: z.number().int().min(0).max(1_000_000).default(0),
  method: z.enum(NEW_PAY_METHODS),
  proof: z.string().max(900_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, 'Invalid screenshot').optional(),
});


const refundSchema = z.object({ paymentId:z.string().regex(/^[a-f\d]{24}$/i), amount:z.number().int().positive().max(1_000_000), method:z.enum(PAY_METHODS), reason:z.string().trim().min(5).max(500) });
const reversalSchema = z.object({ paymentId:z.string().regex(/^[a-f\d]{24}$/i), method:z.enum(PAY_METHODS), reason:z.string().trim().min(5).max(500) });
const expenseSchema = z.object({ amount:z.number().int().positive().max(10_000_000), category:z.string().trim().min(2).max(80), description:z.string().trim().min(3).max(500), method:z.enum(['cash','bank_transfer','easypaisa','jazzcash','card','other']) });
const cashCloseSchema = z.object({ date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/), openingCash:z.number().int().min(0).max(100_000_000), countedClosing:z.number().int().min(0).max(100_000_000), notes:z.string().max(500).optional() });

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


// ---------- Refunds, reversals, expenses and cash closing: admin-only ----------
router.post('/refunds', requireRole('admin'), validate(refundSchema), asyncHandler(async (req,res) => {
  const result=await financial.refundPayment(req.auth!.clinicId,req.auth!.userId,req.body.paymentId,req.body.amount,req.body.method,req.body.reason,'refund');
  await recordAudit(req.auth!,{action:'payment.refund',entityType:'payment',entityId:result.paymentId,entityLabel:`Receipt #${result.receiptNumber}`,changes:[{field:'refundAmount',from:null,to:result.amount},{field:'reason',from:null,to:req.body.reason}]});
  res.status(201).json(result);
}));
router.post('/reversals', requireRole('admin'), validate(reversalSchema), asyncHandler(async (req,res) => {
  const bill=await Bill.findOne({_id:req.body.paymentId,clinicId:req.auth!.clinicId}).lean();
  if(!bill) throw new AppError(404,'Original payment not found');
  const result=await financial.refundPayment(req.auth!.clinicId,req.auth!.userId,req.body.paymentId,bill.amount,req.body.method,req.body.reason,'reversal');
  await recordAudit(req.auth!,{action:'payment.reverse',entityType:'payment',entityId:result.paymentId,entityLabel:`Receipt #${result.receiptNumber}`,changes:[{field:'reversedAmount',from:null,to:result.amount},{field:'reason',from:null,to:req.body.reason}]});
  res.status(201).json(result);
}));
router.get('/cash-position', requireRole('admin'), asyncHandler(async(req,res)=>{
  const date=String(req.query.date??todayString());
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AppError(400,'Invalid date');
  const opening=Math.max(0,Number(req.query.openingCash??0));
  if(!Number.isFinite(opening)) throw new AppError(400,'Invalid opening cash');
  res.json(await financial.cashPosition(req.auth!.clinicId,date,opening));
}));
router.post('/cash-close', requireRole('admin'), validate(cashCloseSchema), asyncHandler(async(req,res)=>{
  const result=await financial.closeCash(req.auth!.clinicId,req.auth!.userId,req.body);
  await recordAudit(req.auth!,{action:'cash.close',entityType:'cash_close',entityId:String(result._id),entityLabel:`Cash close ${result.date}`,changes:[{field:'expectedClosing',from:null,to:result.expectedClosing},{field:'countedClosing',from:null,to:result.countedClosing},{field:'variance',from:null,to:result.variance}]});
  res.status(201).json(result);
}));
router.post('/expenses', requireRole('admin'), validate(expenseSchema), asyncHandler(async(req,res)=>{
  const result=await financial.addExpense(req.auth!.clinicId,req.auth!.userId,req.body);
  await recordAudit(req.auth!,{action:'expense.create',entityType:'expense',entityId:String(result._id),entityLabel:result.category,changes:[{field:'amount',from:null,to:result.amount},{field:'method',from:null,to:result.method},{field:'description',from:null,to:result.description}]});
  res.status(201).json({id:String(result._id),date:result.date,amount:result.amount,category:result.category,method:result.method});
}));
router.get('/financial-totals', requireRole('admin'), asyncHandler(async(req,res)=>{
  const from=String(req.query.from??todayString()), to=String(req.query.to??todayString());
  if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to) throw new AppError(400,'Invalid date range');
  res.json(await financial.financialTotals(req.auth!.clinicId,from,to));
}));
router.get('/ledger', requireRole('admin'), asyncHandler(async(req,res)=>{
  const from=String(req.query.from??todayString()), to=String(req.query.to??todayString());
  if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to) throw new AppError(400,'Invalid date range');
  res.json(await financial.financialLedger(req.auth!.clinicId,from,to));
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

router.get('/financial-export.csv', requireRole('admin'), asyncHandler(async(req,res)=>{
  const range=readRange(req.query); const from=range.from??'0000-01-01'; const to=range.to??todayString();
  const [totals,ledger]=await Promise.all([financial.financialTotals(req.auth!.clinicId,range.from,range.to),financial.financialLedger(req.auth!.clinicId,from,to)]);
  const clinicCurrency = (await Clinic.findById(req.auth!.clinicId).select('settings.currency'))?.settings?.currency ?? 'PKR';
  const rows:(string|number)[][]=[['Financial summary','Amount (' + clinicCurrency + ')'],['Gross collections',totals.grossCollections],['Refunds',totals.totalRefunds],['Net collections',totals.netCollections],['Expenses',totals.totalExpenses],['Net after expenses',totals.netAfterExpenses],[],['Record type','Date','Reference','Amount','Method','Reason / description']];
  for(const r of ledger.refunds) rows.push([r.kind,r.date,r.receiptNumber??r.paymentId,r.amount,r.method,r.reason]);
  for(const e of ledger.expenses) rows.push(['Expense',e.date,e.category,e.amount,e.method,e.description]);
  for(const c of ledger.cashClosings) rows.push(['Cash closing',c.date,'Expected / counted',c.expectedClosing,`Variance ${c.variance}`,c.notes]);
  const csv='\uFEFF'+toCsv(rows);
  res.setHeader('Content-Type','text/csv; charset=utf-8'); res.setHeader('Content-Disposition',`attachment; filename=ClinicQueue_Financial_Ledger_${range.fileLabel}.csv`); res.send(csv);
}));

router.get('/report.pdf', requireRole('admin'), asyncHandler(async (req, res) => {
  const { clinicId } = req.auth!;
  const range = readRange(req.query);
  const [records, clinic] = await Promise.all([reports.loadPayments(clinicId, range), Clinic.findById(clinicId)]);
  const totals = await financial.financialTotals(clinicId,range.from,range.to);
  const pdf = buildReportPdf({
    clinic: { name: clinic?.name ?? '', phone: clinic?.phone ?? '', address: clinic?.address ?? '', currency: clinic?.settings?.currency ?? 'PKR' },
    range,
    summary: { ...reports.summarizePayments(records), ...totals },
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
