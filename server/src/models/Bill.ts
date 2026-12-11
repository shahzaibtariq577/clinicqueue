import { Schema, Types, model } from 'mongoose';

export const PAY_METHODS = ['cash', 'online', 'card'] as const;

export interface IBill {
  clinicId: Types.ObjectId;
  visitId: Types.ObjectId;
  date: string;
  receiptNumber: number;
  fee: number;
  discount: number;
  amount: number;
  method: (typeof PAY_METHODS)[number];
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

export const Bill = model<IBill>('Bill', billSchema);
