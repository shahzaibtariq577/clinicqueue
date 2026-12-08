import { Schema, model } from 'mongoose';

const clinicSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    settings: {
      defaultConsultMinutes: { type: Number, default: 10, min: 1 },
    },
  },
  { timestamps: true }
);

export const Clinic = model('Clinic', clinicSchema);
