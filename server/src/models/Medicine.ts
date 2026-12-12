import { Schema, model } from 'mongoose';

const medicineSchema = new Schema({
  clinicId: { type: Schema.Types.ObjectId, ref: 'Clinic', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  dosageForm: { type: String, default: '', trim: true, maxlength: 40 },
  route: { type: String, default: '', trim: true, maxlength: 40 },
}, { timestamps: true });
medicineSchema.index({ clinicId: 1, name: 1 }, { unique: true });
export const Medicine = model('Medicine', medicineSchema);
