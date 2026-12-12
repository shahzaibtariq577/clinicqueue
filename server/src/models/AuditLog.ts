import { Schema, Types, model } from 'mongoose';

/** Every action that is written to the activity log. Keep this list short and readable. */
export const AUDIT_ACTIONS = [
  'auth.login',
  'patient.create',
  'patient.update',
  'patient.export',
  'patient.view',
  'patient.prescriptions_view',
  'user.create',
  'user.update',
  'user.deactivate',
  'clinic.settings_update',
  'doctor.fee_update',
  'payment.collect',
  'payment.refund',
  'payment.reverse',
  'expense.create',
  'cash.close',
  'prescription.save',
  'visit.create',
  'visit.status_change',
  'visit.notes_update',
  'visit.consultation_update',
  'appointment.book',
  'appointment.cancel',
  'appointment.reschedule',
  'appointment.waitlist_add',
  'appointment.waitlist_remove',
  'appointment.schedule',
  'appointment.check_in',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITIES = [
  'auth',
  'patient',
  'user',
  'clinic',
  'payment',
  'expense',
  'cash_close',
  'prescription',
  'visit',
  'appointment',
] as const;
export type AuditEntity = (typeof AUDIT_ENTITIES)[number];

export interface IAuditChange {
  field: string;
  from?: string | number | boolean | null;
  to?: string | number | boolean | null;
}

export interface IAuditLog {
  clinicId: Types.ObjectId;
  /** Who did it. Name and role are copied here so the log still reads correctly if the user is renamed later. */
  actorId: Types.ObjectId;
  actorName: string;
  actorRole: string;
  action: AuditAction;
  entityType: AuditEntity;
  entityId?: string;
  /** A short human label (a patient name, a receipt number...). Never a phone number, password or medical text. */
  entityLabel?: string;
  changes: IAuditChange[];
  createdAt: Date;
}

const changeSchema = new Schema<IAuditChange>(
  {
    field: { type: String, required: true },
    from: { type: Schema.Types.Mixed },
    to: { type: Schema.Types.Mixed },
  },
  { _id: false }
);

const auditLogSchema = new Schema<IAuditLog>(
  {
    clinicId: { type: Schema.Types.ObjectId, required: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actorName: { type: String, required: true },
    actorRole: { type: String, required: true },
    action: { type: String, enum: AUDIT_ACTIONS, required: true },
    entityType: { type: String, enum: AUDIT_ENTITIES, required: true },
    entityId: { type: String },
    entityLabel: { type: String, maxlength: 200 },
    changes: { type: [changeSchema], default: [] },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ clinicId: 1, createdAt: -1 });
auditLogSchema.index({ clinicId: 1, entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ clinicId: 1, actorId: 1, createdAt: -1 });

// ---- The log is append-only (same idea as the Bill model) ----
// An entry can be created, but never edited or deleted through the app.
const LOCKED = 'Activity log entries cannot be changed or deleted';

auditLogSchema.pre('save', function (next) {
  if (!this.isNew) return next(new Error(LOCKED));
  next();
});
auditLogSchema.pre('deleteOne', { document: true, query: false }, function (next) {
  next(new Error(LOCKED));
});
for (const op of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
] as const) {
  auditLogSchema.pre(op, function (next) {
    next(new Error(LOCKED));
  });
}

export const AuditLog = model<IAuditLog>('AuditLog', auditLogSchema);
