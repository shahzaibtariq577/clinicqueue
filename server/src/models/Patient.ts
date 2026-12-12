import { Schema, Types, model } from 'mongoose';

export const GENDERS = ['male', 'female', 'other'] as const;
export type Gender = (typeof GENDERS)[number];

/** Someone to call in an emergency. All parts are optional on the patient, but name and phone go together. */
export interface IEmergencyContact {
  name: string;
  phone: string; // digits only, like the patient phone
  relation?: string; // e.g. "Father", "Wife"
}

export interface IPatient {
  clinicId: Types.ObjectId;
  name: string;
  phone: string; // normalised, digits only, e.g. 923211234567
  age?: number; // typed age (old records). If dateOfBirth exists, the age is worked out from it instead.
  dateOfBirth?: string; // "YYYY-MM-DD" (clinic time). Optional, so old records keep working.
  gender?: Gender;
  address?: string;
  emergencyContact?: IEmergencyContact;
  createdAt: Date;
  updatedAt: Date;
}

const emergencyContactSchema = new Schema<IEmergencyContact>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true },
    relation: { type: String, trim: true, maxlength: 50 },
  },
  { _id: false }
);

const patientSchema = new Schema<IPatient>(
  {
    clinicId: { type: Schema.Types.ObjectId, ref: 'Clinic', required: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    age: { type: Number, min: 0, max: 120 },
    dateOfBirth: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    gender: { type: String, enum: GENDERS },
    address: { type: String, trim: true, maxlength: 300 },
    emergencyContact: { type: emergencyContactSchema },
  },
  { timestamps: true }
);

// One patient per phone number inside one clinic.
patientSchema.index({ clinicId: 1, phone: 1 }, { unique: true });
patientSchema.index({ clinicId: 1, name: 1 });
patientSchema.index({ clinicId: 1, createdAt: -1 });

export const Patient = model<IPatient>('Patient', patientSchema);
