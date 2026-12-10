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
