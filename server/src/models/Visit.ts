import { Schema, Types, model } from 'mongoose';

export const VISIT_STATUSES = [
  'waiting',
  'called',
  'in_consultation',
  'done',
  'no_show',
  'cancelled',
] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];
export const VISIT_PRIORITIES = ['normal', 'urgent', 'emergency'] as const;
export type VisitPriority = (typeof VISIT_PRIORITIES)[number];

export interface IQueueHistoryEntry {
  action: 'status' | 'reorder' | 'transfer' | 'priority';
  actorId: Types.ObjectId;
  actorName: string;
  actorRole: string;
  at: Date;
  reason: string;
  from?: string;
  to?: string;
}

export interface IVisit {
  clinicId: Types.ObjectId;
  patientId: Types.ObjectId;
  doctorId: Types.ObjectId;
  date: string; // "YYYY-MM-DD" (clinic time)
  tokenNumber: number;
  /** Queue order is independent of the printed token number; missing on legacy records. */
  queueOrder?: number;
  priority?: VisitPriority;
  priorityRank?: number;
  queueHistory?: IQueueHistoryEntry[];
  status: VisitStatus;
  trackingId: string;
  notes: string;
  calledAt?: Date;
  startedAt?: Date;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const visitSchema = new Schema<IVisit>(
  {
    clinicId: { type: Schema.Types.ObjectId, ref: 'Clinic', required: true },
    patientId: { type: Schema.Types.ObjectId, ref: 'Patient', required: true },
    doctorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true },
    tokenNumber: { type: Number, required: true },
    queueOrder: { type: Number, min: 0 },
    priority: { type: String, enum: VISIT_PRIORITIES, default: 'normal' },
    priorityRank: { type: Number, min: 0, max: 2 },
    queueHistory: {
      type: [{
        action: { type: String, enum: ['status', 'reorder', 'transfer', 'priority'], required: true },
        actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        actorName: { type: String, required: true, maxlength: 120 },
        actorRole: { type: String, required: true },
        at: { type: Date, required: true },
        reason: { type: String, required: true, maxlength: 300 },
        from: { type: String, maxlength: 120 },
        to: { type: String, maxlength: 120 },
      }],
      default: [],
    },
    status: { type: String, enum: VISIT_STATUSES, default: 'waiting', required: true },
    trackingId: { type: String, required: true, unique: true },
    notes: { type: String, default: '' },
    calledAt: Date,
    startedAt: Date,
    completedAt: Date,
  },
  { timestamps: true }
);

visitSchema.index({ clinicId: 1, doctorId: 1, date: 1, status: 1 });

// A token number can never repeat for the same doctor on the same day.
visitSchema.index({ clinicId: 1, doctorId: 1, date: 1, tokenNumber: 1 }, { unique: true });

// A doctor can have only ONE patient in consultation at a time (per day).
visitSchema.index(
  { clinicId: 1, doctorId: 1, date: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'in_consultation' },
    name: 'one_in_consultation_per_doctor_per_day',
  }
);

export const Visit = model<IVisit>('Visit', visitSchema);
