import { Schema, model } from 'mongoose';

const id = (ref: string) => ({ type: Schema.Types.ObjectId, ref, required: true });
const schema = new Schema(
  {
    clinicId: id('Clinic'),
    patientId: id('Patient'),
    doctorId: id('User'),
    createdBy: id('User'),
    date: { type: String, required: true },
    status: { type: String, enum: ['waiting', 'booked', 'removed'], default: 'waiting' },
  },
  { timestamps: true }
);
schema.index({ clinicId: 1, patientId: 1, doctorId: 1, date: 1 }, { unique: true, partialFilterExpression: { status: 'waiting' } });

export const WaitingEntry = model('WaitingEntry', schema);
