import { Schema, Types, model } from 'mongoose';

export interface IPrescriptionItem {
  name: string;
  dose: string; // e.g. "500mg"
  frequency: string; // e.g. "1+0+1" or "Twice a day"
  days: number | null;
  instructions: string; // e.g. "After meals"
}

export interface IPrescription {
  clinicId: Types.ObjectId;
  visitId: Types.ObjectId;
  patientId: Types.ObjectId;
  doctorId: Types.ObjectId;
  date: string; // "YYYY-MM-DD" (the visit day)
  items: IPrescriptionItem[];
  advice: string;
  createdAt: Date;
  updatedAt: Date;
}

const itemSchema = new Schema<IPrescriptionItem>(
  {
    name: { type: String, required: true, trim: true },
    dose: { type: String, default: '', trim: true },
    frequency: { type: String, default: '', trim: true },
    days: { type: Number, default: null, min: 1 },
    instructions: { type: String, default: '', trim: true },
  },
  { _id: false }
);

const prescriptionSchema = new Schema<IPrescription>(
  {
    clinicId: { type: Schema.Types.ObjectId, ref: 'Clinic', required: true },
    visitId: { type: Schema.Types.ObjectId, ref: 'Visit', required: true },
    patientId: { type: Schema.Types.ObjectId, ref: 'Patient', required: true },
    doctorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true },
    items: { type: [itemSchema], default: [] },
    advice: { type: String, default: '' },
  },
  { timestamps: true }
);

// One prescription per visit (the doctor can edit it).
prescriptionSchema.index({ clinicId: 1, visitId: 1 }, { unique: true });
prescriptionSchema.index({ clinicId: 1, patientId: 1, date: -1 });

export const Prescription = model<IPrescription>('Prescription', prescriptionSchema);
