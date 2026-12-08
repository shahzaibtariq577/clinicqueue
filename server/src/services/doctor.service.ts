import { User } from '../models/User';

/** Active doctors of one clinic: used by the receptionist to pick a doctor for a token. */
export async function listDoctors(clinicId: string) {
  const doctors = await User.find({ clinicId, role: 'doctor', isActive: true }).sort({ name: 1 });
  return doctors.map((d) => ({
    id: d.id as string,
    name: d.name as string,
    speciality: (d.speciality as string | undefined) ?? null,
  }));
}
