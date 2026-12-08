import { Schema, Types, model } from 'mongoose';

export const GENDERS = ['male', 'female', 'other'] as const;
export type Gender = (typeof GENDERS)[number];

export interface IPatient {
  clinicId: Types.ObjectId;
  name: string;
  phone: string; // normalised, digits only, e.g. 923211234567
  age?: number;
  gender?: Gender;
  createdAt: Date;
  updatedAt: Date;
}

const patientSchema = new Schema<IPatient>(
  {
    clinicId: { type: Schema.Types.ObjectId, ref: 'Clinic', required: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    age: { type: Number, min: 0, max: 120 },
    gender: { type: String, enum: GENDERS },
  },
  { timestamps: true }
);

// One patient per phone number inside one clinic.
patientSchema.index({ clinicId: 1, phone: 1 }, { unique: true });
patientSchema.index({ clinicId: 1, name: 1 });

export const Patient = model<IPatient>('Patient', patientSchema);
