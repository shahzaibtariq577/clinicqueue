import { Bill, IBill } from '../models/Bill';
import { Clinic } from '../models/Clinic';
import { Counter } from '../models/Counter';
import '../models/Patient';
import { User } from '../models/User';
import { Visit } from '../models/Visit';
import { AppError } from '../utils/AppError';
import { todayString } from '../utils/date';
import { notifyVisitChanged } from '../sockets/emit';
import { assertCashOpen } from './financial.service';

type Named = { name: string } | null;
type Doc = { name: string; fee?: number | null } | null;

/** Today's visits with their payment (if paid) and today's income. */
export async function today(clinicId: string) {
  const date = todayString();
  const [clinic, visits, bills] = await Promise.all([
    Clinic.findById(clinicId),
    Visit.find({ clinicId, date })
      .sort({ createdAt: 1 })
      .populate<{ patientId: Named }>('patientId', 'name')
      .populate<{ doctorId: Doc }>('doctorId', 'name fee'),
    Bill.find({ clinicId, date }),
  ]);
  const paid = new Map(bills.map((b) => [String(b.visitId), b]));
  const rows = visits
    // A cancelled or no-show visit is hidden unless money was already taken for it.
    .filter((v) => paid.has(v.id) || !['cancelled', 'no_show'].includes(v.status))
    .map((v) => {
      const b = paid.get(v.id);
      return {
        visitId: v.id as string,
        token: v.tokenNumber,
        patient: v.patientId?.name ?? 'Unknown',
        doctor: v.doctorId?.name ?? 'Unknown',
        fee: v.doctorId?.fee ?? clinic?.settings?.doctorFee ?? 0,
        bill: b
          ? { receiptNumber: b.receiptNumber, fee: b.fee, discount: b.discount, amount: b.amount, method: b.method, paidAt: b.createdAt, hasProof: b.hasProof }
          : null,
      };
    });
  return {
    date,
    clinic: { name: clinic?.name ?? '', phone: clinic?.phone ?? '', address: clinic?.address ?? '' },
    income: bills.reduce((sum, b) => sum + b.amount, 0),
    rows,
  };
}

export async function collect(
  clinicId: string,
  userId: string,
  input: { visitId: string; discount: number; method: IBill['method']; proof?: string }
) {
  const date = todayString();
  // clinicId in the filter keeps other clinics' visits invisible.
  const visit = await Visit.findOne({ _id: input.visitId, clinicId, date });
  if (!visit) throw new AppError(404, 'Visit not found for today');
  if (['cancelled', 'no_show'].includes(visit.status)) {
    throw new AppError(400, 'Cannot take a fee for a cancelled or no-show visit');
  }
  if (await Bill.exists({ clinicId, visitId: visit._id })) throw new AppError(409, 'This visit is already paid');

  // The fee comes from Clinic Settings, never from the browser.
  const doctor = await User.findOne({ _id: visit.doctorId, clinicId });
  const fee = doctor?.fee ?? (await Clinic.findById(clinicId))?.settings?.doctorFee ?? 0;
  if (fee <= 0) throw new AppError(400, 'Set the doctor fee in Clinic Settings first');
  if (input.discount > fee) throw new AppError(400, 'Discount cannot be more than the fee');

  await assertCashOpen(clinicId,date,input.method);

  // Receipt numbers reuse the Counter collection (one counter per clinic).
  const counter = await Counter.findOneAndUpdate(
    { clinicId, doctorId: clinicId, date: 'receipts' },
    { $inc: { lastToken: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  try {
    await Bill.create({
      clinicId,
      visitId: visit._id,
      date,
      receiptNumber: counter.lastToken,
      fee,
      discount: input.discount,
      amount: fee - input.discount,
      method: input.method,
      collectedBy: userId,
      proof: input.method === 'cash' ? undefined : input.proof,
      hasProof: input.method !== 'cash' && !!input.proof,
    });
  } catch (err) {
    // Two clicks at the same moment: the unique index stops the second one.
    if ((err as { code?: number }).code === 11000) throw new AppError(409, 'This visit is already paid');
    throw err;
  }
  // Payment makes a waiting token eligible for the doctor's queue and public waiting-room display.
  await notifyVisitChanged(visit);
  return visit;
}

export async function proof(clinicId: string, visitId: string) {
  const bill = await Bill.findOne({ clinicId, visitId }).select('+proof');
  if (!bill?.proof) throw new AppError(404, 'No screenshot saved for this payment');
  return bill.proof;
}

export async function doctorFees(clinicId: string) {
  const doctors = await User.find({ clinicId, role: 'doctor', isActive: true }).sort({ name: 1 });
  return doctors.map((d) => ({ id: d.id as string, name: d.name, fee: d.fee ?? null }));
}

export async function setDoctorFee(clinicId: string, doctorId: string, fee: number | null) {
  const change = fee === null ? { $unset: { fee: 1 } } : { $set: { fee } };
  const doctor = await User.findOneAndUpdate({ _id: doctorId, clinicId, role: 'doctor' }, change);
  if (!doctor) throw new AppError(404, 'Doctor not found');
}
