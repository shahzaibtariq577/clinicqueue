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
      logoUrl: { type: String, trim: true, maxlength: 500 },
      currency: { type: String, enum: ['PKR', 'USD', 'EUR', 'GBP'], default: 'PKR' },
      timezone: { type: String, default: 'Asia/Karachi', maxlength: 80 },
      appointmentLeadDays: { type: Number, min: 1, max: 90, default: 90 },
      receiptFooter: { type: String, trim: true, maxlength: 300 },
      prescriptionFooter: { type: String, trim: true, maxlength: 300 },
      notifications: { appointmentReminders: { type: Boolean, default: true }, paymentAlerts: { type: Boolean, default: true }, queueUpdates: { type: Boolean, default: true }, whatsappAppointments: { type: Boolean, default: true }, whatsappReminders: { type: Boolean, default: true }, whatsappFollowUps: { type: Boolean, default: true }, whatsappQueueUpdates: { type: Boolean, default: true }, whatsappTemplates: { appointmentConfirmation: { type: String, maxlength: 500 }, appointmentReminder: { type: String, maxlength: 500 }, appointmentRescheduled: { type: String, maxlength: 500 }, appointmentCancelled: { type: String, maxlength: 500 }, followUp: { type: String, maxlength: 500 }, tokenUpdate: { type: String, maxlength: 500 } } },
    },
  },
  { timestamps: true }
);

export const Clinic = model('Clinic', clinicSchema);
