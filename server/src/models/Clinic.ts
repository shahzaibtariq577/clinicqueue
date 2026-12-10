import { Schema, model } from 'mongoose';
import { WEEK_DAYS } from '../utils/clinicSettings';

const workingDaySchema = new Schema(
  {
    day: { type: String, enum: WEEK_DAYS, required: true },
    isOpen: { type: Boolean, required: true },
    open: { type: String, required: true },
    close: { type: String, required: true },
  },
  { _id: false }
);

const clinicSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    settings: {
      defaultConsultMinutes: { type: Number, default: 10, min: 1 },
      // Whole rupees. Used as the default fee when billing is added.
      doctorFee: { type: Number, default: 0, min: 0 },
      // Not set for older clinics: the API then shows the defaults (see utils/clinicSettings.ts).
      workingHours: { type: [workingDaySchema], default: undefined },
    },
  },
  { timestamps: true }
);

export const Clinic = model('Clinic', clinicSchema);
