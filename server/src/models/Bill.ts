import { Schema, Types, model } from 'mongoose';

// 'cash', 'bank_transfer', 'card' and 'other' are offered on the Billing page.
// 'online' is the old "Easypaisa / JazzCash" value: it stays valid so old payments keep working.
export const PAY_METHODS = ['cash', 'bank_transfer', 'easypaisa', 'jazzcash', 'card', 'other', 'online'] as const;
/** Methods allowed for NEW payments. 'online' is only kept for old records. */
export const NEW_PAY_METHODS = ['cash', 'bank_transfer', 'easypaisa', 'jazzcash', 'card', 'other'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

export interface IBill {
  clinicId: Types.ObjectId;
  visitId: Types.ObjectId;
  date: string;
  receiptNumber: number;
  /** Snapshot of the doctor's consultation fee at the moment of payment. Never changes afterwards. */
  fee: number;
  discount: number;
  amount: number;
  method: PayMethod;
  collectedBy: Types.ObjectId;
  proof?: string;
  hasProof: boolean;
  createdAt: Date;
}

const billSchema = new Schema<IBill>(
  {
    clinicId: { type: Schema.Types.ObjectId, required: true },
    visitId: { type: Schema.Types.ObjectId, ref: 'Visit', required: true },
    date: { type: String, required: true },
    receiptNumber: { type: Number, required: true },
    fee: { type: Number, required: true, min: 0 },
    discount: { type: Number, required: true, min: 0 },
    amount: { type: Number, required: true, min: 0 },
    method: { type: String, enum: PAY_METHODS, required: true },
    collectedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    proof: { type: String, select: false }, // payment screenshot
    hasProof: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// One visit can be paid only once.
billSchema.index({ clinicId: 1, visitId: 1 }, { unique: true });
billSchema.index({ clinicId: 1, date: 1 });
// A receipt number is never used twice inside one clinic.
billSchema.index({ clinicId: 1, receiptNumber: 1 }, { unique: true });

// ---- Financial records are write-once ----
// A payment can be created, but never edited or deleted through the app.
// (Receipts, reports and exports only ever READ bills.)
const LOCKED = 'Payment records cannot be changed or deleted';

billSchema.pre('save', function (next) {
  if (!this.isNew) return next(new Error(LOCKED));
  next();
});

billSchema.pre('deleteOne', { document: true, query: false }, function (next) {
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
  billSchema.pre(op, function (next) {
    next(new Error(LOCKED));
  });
}

export const Bill = model<IBill>('Bill', billSchema);
