import { Schema, Types, model } from 'mongoose';

export const ROLES = ['admin', 'receptionist', 'doctor'] as const;
export type Role = (typeof ROLES)[number];

const userSchema = new Schema(
  {
    clinicId: { type: Schema.Types.ObjectId, ref: 'Clinic', required: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date },
    // Incremented after password resets to invalidate every previously issued JWT.
    sessionVersion: { type: Number, default: 0, min: 0 },
    speciality: { type: String, trim: true },
    // doctors only; empty means the clinic hours and consultation minutes
    workDays: { type: [{ _id: false, day: String, isOpen: Boolean, open: String, close: String }], default: undefined },
    slotMinutes: { type: Number, min: 5, max: 120 },
    fee: { type: Number, min: 1 }, // doctors only; empty means the clinic default
  },
  { timestamps: true }
);

export const User = model('User', userSchema);

interface PublicUserSource {
  _id: Types.ObjectId;
  clinicId: Types.ObjectId;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  speciality?: string | null;
  lastLoginAt?: Date | null;
}

/** The only shape of a user that ever leaves the API. Never includes passwordHash. */
export function toPublicUser(u: PublicUserSource) {
  return {
    id: u._id.toString(),
    clinicId: u.clinicId.toString(),
    name: u.name,
    email: u.email,
    role: u.role,
    isActive: u.isActive,
    speciality: u.speciality ?? null,
    lastLoginAt: u.lastLoginAt ?? null,
  };
}
