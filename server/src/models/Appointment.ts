import { Schema, Types, model } from 'mongoose';

export const APPOINTMENT_STATUSES = ['booked', 'converted', 'cancelled'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export interface IAppointment {
  clinicId: Types.ObjectId;
  patientId: Types.ObjectId;
  doctorId: Types.ObjectId;
  date: string; // "YYYY-MM-DD" (clinic time)
  time: string; // "HH:MM" or "" when no time is given
  note: string;
  status: AppointmentStatus;
  visitId?: Types.ObjectId; // the token, once converted
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const appointmentSchema = new Schema<IAppointment>(
  {
    clinicId: { type: Schema.Types.ObjectId, ref: 'Clinic', required: true },
    patientId: { type: Schema.Types.ObjectId, ref: 'Patient', required: true },
    doctorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true },
    time: { type: String, default: '' },
    note: { type: String, default: '' },
    status: { type: String, enum: APPOINTMENT_STATUSES, default: 'booked', required: true },
    visitId: { type: Schema.Types.ObjectId, ref: 'Visit' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

appointmentSchema.index({ clinicId: 1, date: 1, doctorId: 1, status: 1 });

// The same patient cannot have two open bookings with the same doctor on the same day.
appointmentSchema.index(
  { clinicId: 1, patientId: 1, doctorId: 1, date: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'booked' },
    name: 'one_open_booking_per_patient_doctor_day',
  }
);

export const Appointment = model<IAppointment>('Appointment', appointmentSchema);
