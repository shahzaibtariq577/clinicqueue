import { Bill } from '../models/Bill';
import { Clinic } from '../models/Clinic';
import { User } from '../models/User';
import { IVisit, Visit } from '../models/Visit';
import { AppError } from '../utils/AppError';
import { isTrackingId } from '../utils/trackingId';
import { estimateWait, minutesPerPatient, WaitEstimate } from '../utils/waitEstimate';

/**
 * Everything a patient may see about their own token. Nothing else must ever be added here:
 * no phone, no notes, no patient names, no other patients' details.
 */
export interface PublicTracking {
  clinicName: string;
  clinicPhone: string;
  clinicAddress: string;
  doctorName: string;
  lastUpdatedAt: string;
  tokenNumber: number;
  status: IVisit['status'];
  patientsAhead: number; // paid waiting/called visits ahead by priority and manual queue order
  nowServing: number | null; // token that is in consultation right now
  estimatedWait: WaitEstimate | null; // a rough range in minutes; null when the token is not waiting
  paymentPending?: true; // only present while this token still has to pay the fee
}

type VisitLike = Pick<IVisit, 'clinicId' | 'doctorId' | 'date' | 'trackingId' | 'tokenNumber' | 'status'> & Partial<Pick<IVisit, 'queueOrder' | 'priorityRank' | 'priority'>>;

/** Active = still waiting for the doctor (waiting or called). */
const WAITING_STATUSES = ['waiting', 'called'] as const;

/** Ids of the visits that have paid on this day. */
async function paidVisitIds(visit: VisitLike): Promise<Set<string>> {
  const ids = await Bill.distinct('visitId', { clinicId: visit.clinicId, date: visit.date });
  return new Set(ids.map(String));
}

async function loadNames(visit: VisitLike) {
  const [clinic, doctor] = await Promise.all([
    Clinic.findById(visit.clinicId).select('name phone address settings'),
    User.findOne({ _id: visit.doctorId, clinicId: visit.clinicId }).select('name'),
  ]);
  return {
    clinicName: clinic?.name ?? '',
    clinicPhone: clinic?.phone ?? '',
    clinicAddress: clinic?.address ?? '',
    doctorName: (doctor?.name as string | undefined) ?? '',
    defaultMinutes: clinic?.settings?.defaultConsultMinutes ?? 10,
  };
}

/** How long one consultation takes for this doctor today (real average if enough data, else the default). */
async function consultMinutes(visit: VisitLike, defaultMinutes: number): Promise<number> {
  const finished = await Visit.find({
    clinicId: visit.clinicId,
    doctorId: visit.doctorId,
    date: visit.date,
    status: 'done',
    startedAt: { $exists: true },
    completedAt: { $exists: true },
  }).select('startedAt completedAt');
  const durations = finished.map((v) => v.completedAt!.getTime() - v.startedAt!.getTime());
  return minutesPerPatient(durations, defaultMinutes);
}

function waitFor(
  visit: VisitLike,
  patientsAhead: number,
  serving: number | null,
  minutes: number
): WaitEstimate | null {
  if (!(WAITING_STATUSES as readonly string[]).includes(visit.status)) return null;
  return estimateWait({ patientsAhead, someoneInConsultation: serving !== null, minutesPerPatient: minutes });
}

/** Removes the helper field so it never reaches the public response. */
function publicNames(n: { clinicName: string; clinicPhone: string; clinicAddress: string; doctorName: string }) {
  return { clinicName: n.clinicName, clinicPhone: n.clinicPhone, clinicAddress: n.clinicAddress, doctorName: n.doctorName };
}

async function nowServing(visit: VisitLike): Promise<number | null> {
  const serving = await Visit.findOne({
    clinicId: visit.clinicId,
    doctorId: visit.doctorId,
    date: visit.date,
    status: 'in_consultation',
  }).select('tokenNumber');
  return serving?.tokenNumber ?? null;
}

function aheadOf(visit: VisitLike, waiting: Array<{ tokenNumber: number; queueOrder?: number; priorityRank?: number }>): number {
  if (!(WAITING_STATUSES as readonly string[]).includes(visit.status)) return 0;
  const rank = visit.priorityRank ?? (visit.priority === 'emergency' ? 2 : visit.priority === 'urgent' ? 1 : 0);
  const order = visit.queueOrder ?? visit.tokenNumber;
  return waiting.filter((t) => {
    const otherRank = t.priorityRank ?? 0;
    const otherOrder = t.queueOrder ?? t.tokenNumber;
    return otherRank > rank || (otherRank === rank && (otherOrder < order || (otherOrder === order && t.tokenNumber < visit.tokenNumber)));
  }).length;
}

/** Used by the public page: GET /api/public/track/:trackingId */
export async function getPublicTracking(trackingId: string): Promise<PublicTracking> {
  if (!isTrackingId(trackingId)) throw new AppError(404, 'Token not found');
  const visit = await Visit.findOne({ trackingId });
  if (!visit) throw new AppError(404, 'Token not found');

  const [names, serving, waiting, paid] = await Promise.all([
    loadNames(visit),
    nowServing(visit),
    Visit.find({
      clinicId: visit.clinicId,
      doctorId: visit.doctorId,
      date: visit.date,
      status: { $in: WAITING_STATUSES },
    }).select('tokenNumber status queueOrder priorityRank'),
    paidVisitIds(visit),
  ]);

  // Same rule as the doctor's queue: a waiting patient counts only after paying.
  const inQueue = waiting.filter((w) => w.status === 'called' || paid.has(String(w._id)));
  const unpaid = visit.status === 'waiting' && !paid.has(String(visit._id));
  const ahead = unpaid ? 0 : aheadOf(visit, inQueue);
  const minutes = await consultMinutes(visit, names.defaultMinutes);

  return {
    ...publicNames(names),
    lastUpdatedAt: new Date().toISOString(),
    tokenNumber: visit.tokenNumber,
    status: visit.status,
    patientsAhead: ahead,
    nowServing: serving,
    estimatedWait: unpaid ? null : waitFor(visit, ahead, serving, minutes),
    ...(unpaid ? { paymentPending: true as const } : {}),
  };
}

/**
 * After a change: the new tracking info for the changed visit AND for everyone still waiting
 * with the same doctor today (their position or the "now serving" token may have changed).
 */
export async function snapshotsAfterChange(changed: VisitLike): Promise<{ trackingId: string; data: PublicTracking }[]> {
  const [names, serving, waiting, paid] = await Promise.all([
    loadNames(changed),
    nowServing(changed),
    Visit.find({
      clinicId: changed.clinicId,
      doctorId: changed.doctorId,
      date: changed.date,
      status: { $in: WAITING_STATUSES },
    }).select('tokenNumber trackingId status queueOrder priorityRank priority'),
    paidVisitIds(changed),
  ]);
  const waitingTokens = waiting.filter((w) => w.status === 'called' || paid.has(String(w._id))); 
  const unpaidIds = new Set(waiting.filter((w) => w.status === 'waiting' && !paid.has(String(w._id))).map((w) => w.trackingId));
  const minutes = await consultMinutes(changed, names.defaultMinutes);

  const targets: VisitLike[] = waiting.map((w) => ({
    clinicId: changed.clinicId,
    doctorId: changed.doctorId,
    date: changed.date,
    trackingId: w.trackingId,
    tokenNumber: w.tokenNumber,
    queueOrder: w.queueOrder ?? w.tokenNumber,
    priorityRank: w.priorityRank ?? 0,
    priority: w.priority ?? 'normal',
    status: w.status,
  }));
  if (!targets.some((t) => t.trackingId === changed.trackingId)) targets.push(changed); // e.g. just finished

  return targets.map((t) => {
    const unpaid = unpaidIds.has(t.trackingId);
    const ahead = unpaid ? 0 : aheadOf(t, waitingTokens);
    return {
      trackingId: t.trackingId,
      data: {
        ...publicNames(names),
        lastUpdatedAt: new Date().toISOString(),
        tokenNumber: t.tokenNumber,
        status: t.status,
        patientsAhead: ahead,
        nowServing: serving,
        estimatedWait: unpaid ? null : waitFor(t, ahead, serving, minutes),
        ...(unpaid ? { paymentPending: true as const } : {}),
      },
    };
  });
}


/** Public waiting-room display: token numbers and statuses only; no patient identifiers or clinical data. */
export async function getWaitingRoomDisplay(clinicId: string) {
  if (!/^[a-f\d]{24}$/i.test(clinicId)) throw new AppError(404, 'Display not found');
  const [clinic, doctors] = await Promise.all([
    Clinic.findById(clinicId).select('name'),
    User.find({ clinicId, role: 'doctor', isActive: true }).select('_id name').sort({ name: 1 }),
  ]);
  if (!clinic) throw new AppError(404, 'Display not found');
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const paidIds = await Bill.distinct('visitId', { clinicId, date });
  const visits = await Visit.find({ clinicId, date, status: { $in: ['waiting', 'called', 'in_consultation'] }, $or: [{ status: { $in: ['called', 'in_consultation'] } }, { _id: { $in: paidIds } }] })
    .select('doctorId tokenNumber status queueOrder priorityRank');
  visits.sort((a, b) => (b.priorityRank ?? 0) - (a.priorityRank ?? 0) || (a.queueOrder ?? a.tokenNumber) - (b.queueOrder ?? b.tokenNumber) || a.tokenNumber - b.tokenNumber);
  return {
    clinicName: clinic.name,
    date,
    doctors: doctors.map((doctor) => {
      const own = visits.filter((v) => String(v.doctorId) === String(doctor._id));
      const serving = own.find((v) => v.status === 'in_consultation');
      return {
        doctorName: doctor.name,
        nowServing: serving?.tokenNumber ?? null,
        waiting: own.filter((v) => v.status === 'waiting' || v.status === 'called').slice(0, 12).map((v) => ({
          tokenNumber: v.tokenNumber,
          status: v.status,
        })),
      };
    }),
  };
}
