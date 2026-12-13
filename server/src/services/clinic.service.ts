import { Clinic } from '../models/Clinic';
import { UpdateClinicSettingsInput } from '../schemas/clinic.schema';
import { AppError } from '../utils/AppError';
import { toPublicClinic, WEEK_DAYS } from '../utils/clinicSettings';

// clinicId always comes from the JWT, never from the request body or URL.

export async function getClinicSettings(clinicId: string) {
  const clinic = await Clinic.findById(clinicId);
  if (!clinic) throw new AppError(404, 'Clinic not found');
  return toPublicClinic(clinic);
}

export async function updateClinicSettings(clinicId: string, input: UpdateClinicSettingsInput) {
  const set: Record<string, unknown> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.phone !== undefined) set.phone = input.phone;
  if (input.address !== undefined) set.address = input.address;
  if (input.defaultConsultMinutes !== undefined) {
    set['settings.defaultConsultMinutes'] = input.defaultConsultMinutes;
  }
  if (input.doctorFee !== undefined) set['settings.doctorFee'] = input.doctorFee;
  if (input.logoUrl !== undefined) set['settings.logoUrl'] = input.logoUrl;
  if (input.currency !== undefined) set['settings.currency'] = input.currency;
  if (input.timezone !== undefined) set['settings.timezone'] = input.timezone;
  if (input.appointmentLeadDays !== undefined) set['settings.appointmentLeadDays'] = input.appointmentLeadDays;
  if (input.receiptFooter !== undefined) set['settings.receiptFooter'] = input.receiptFooter;
  if (input.prescriptionFooter !== undefined) set['settings.prescriptionFooter'] = input.prescriptionFooter;
  if (input.notifications !== undefined) {
    for (const [key, value] of Object.entries(input.notifications)) set[`settings.notifications.${key}`] = value;
  }
  if (input.workingHours !== undefined) {
    // Always saved Monday to Sunday, whatever order the client sent.
    set['settings.workingHours'] = [...input.workingHours].sort(
      (a, b) => WEEK_DAYS.indexOf(a.day) - WEEK_DAYS.indexOf(b.day)
    );
  }

  const clinic = await Clinic.findByIdAndUpdate(clinicId, { $set: set }, { new: true, runValidators: true });
  if (!clinic) throw new AppError(404, 'Clinic not found');
  return toPublicClinic(clinic);
}
