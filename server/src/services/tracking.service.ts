import { Clinic } from '../models/Clinic';
import { User } from '../models/User';
import { IVisit, Visit } from '../models/Visit';
import { AppError } from '../utils/AppError';
import { isTrackingId } from '../utils/trackingId';

/**
 * Everything a patient may see about their own token. Nothing else must ever be added here:
 * no phone, no notes, no patient names, no other patients' details.
 */
export interface PublicTracking {
  clinicName: string;
  doctorName: string;
  tokenNumber: number;
  status: IVisit['status'];
  patientsAhead: number; // waiting or called, same doctor, same day, lower token
  nowServing: number | null; // token that is in consultation right now
}

type VisitLike = Pick<IVisit, 'clinicId' | 'doctorId' | 'date' | 'trackingId' | 'tokenNumber' | 'status'>;

/** Active = still waiting for the doctor (waiting or called). */
const WAITING_STATUSES = ['waiting', 'called'] as const;

async function loadNames(visit: VisitLike) {
  const [clinic, doctor] = await Promise.all([
    Clinic.findById(visit.clinicId).select('name'),
    User.findOne({ _id: visit.doctorId, clinicId: visit.clinicId }).select('name'),
  ]);
  return { clinicName: clinic?.name ?? '', doctorName: (doctor?.name as string | undefined) ?? '' };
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

function aheadOf(visit: VisitLike, waitingTokens: number[]): number {
  if (!(WAITING_STATUSES as readonly string[]).includes(visit.status)) return 0;
  return waitingTokens.filter((t) => t < visit.tokenNumber).length;
}

/** Used by the public page: GET /api/public/track/:trackingId */
export async function getPublicTracking(trackingId: string): Promise<PublicTracking> {
  if (!isTrackingId(trackingId)) throw new AppError(404, 'Token not found');
  const visit = await Visit.findOne({ trackingId });
  if (!visit) throw new AppError(404, 'Token not found');

  const [names, serving, waiting] = await Promise.all([
    loadNames(visit),
    nowServing(visit),
    Visit.find({
      clinicId: visit.clinicId,
      doctorId: visit.doctorId,
      date: visit.date,
      status: { $in: WAITING_STATUSES },
    }).select('tokenNumber'),
  ]);

  return {
    ...names,
    tokenNumber: visit.tokenNumber,
    status: visit.status,
    patientsAhead: aheadOf(visit, waiting.map((w) => w.tokenNumber)),
    nowServing: serving,
  };
}

/**
 * After a change: the new tracking info for the changed visit AND for everyone still waiting
 * with the same doctor today (their position or the "now serving" token may have changed).
 */
export async function snapshotsAfterChange(changed: VisitLike): Promise<{ trackingId: string; data: PublicTracking }[]> {
  const [names, serving, waiting] = await Promise.all([
    loadNames(changed),
    nowServing(changed),
    Visit.find({
      clinicId: changed.clinicId,
      doctorId: changed.doctorId,
      date: changed.date,
      status: { $in: WAITING_STATUSES },
    }).select('tokenNumber trackingId status'),
  ]);
  const waitingTokens = waiting.map((w) => w.tokenNumber);

  const targets: VisitLike[] = waiting.map((w) => ({
    clinicId: changed.clinicId,
    doctorId: changed.doctorId,
    date: changed.date,
    trackingId: w.trackingId,
    tokenNumber: w.tokenNumber,
    status: w.status,
  }));
  if (!targets.some((t) => t.trackingId === changed.trackingId)) targets.push(changed); // e.g. just finished

  return targets.map((t) => ({
    trackingId: t.trackingId,
    data: {
      ...names,
      tokenNumber: t.tokenNumber,
      status: t.status,
      patientsAhead: aheadOf(t, waitingTokens),
      nowServing: serving,
    },
  }));
}
