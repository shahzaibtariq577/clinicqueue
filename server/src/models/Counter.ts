import { Schema, Types, model } from 'mongoose';

export interface ICounter {
  clinicId: Types.ObjectId;
  doctorId: Types.ObjectId;
  date: string; // "YYYY-MM-DD"
  lastToken: number;
}

const counterSchema = new Schema<ICounter>({
  clinicId: { type: Schema.Types.ObjectId, required: true },
  doctorId: { type: Schema.Types.ObjectId, required: true },
  date: { type: String, required: true },
  lastToken: { type: Number, required: true, default: 0 },
});

// This unique index is what makes the token counter safe.
counterSchema.index({ clinicId: 1, doctorId: 1, date: 1 }, { unique: true });

export const Counter = model<ICounter>('Counter', counterSchema);
