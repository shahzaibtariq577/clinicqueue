import bcrypt from 'bcryptjs';
import { env } from '../config/env';
import { Clinic } from '../models/Clinic';
import { User, toPublicUser } from '../models/User';
import { LoginInput, RegisterClinicInput } from '../schemas/auth.schema';
import { AppError } from '../utils/AppError';
import { signToken } from '../utils/jwt';

export const BCRYPT_COST = env.NODE_ENV === 'test' ? 4 : 12;

export async function registerClinic(input: RegisterClinicInput) {
  const email = input.email.toLowerCase();
  if (await User.exists({ email })) throw new AppError(409, 'Email already registered');

  const clinic = await Clinic.create({
    name: input.clinicName,
    phone: input.clinicPhone,
    address: input.clinicAddress,
  });

  try {
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
    const user = await User.create({
      clinicId: clinic._id,
      name: input.adminName,
      email,
      passwordHash,
      role: 'admin',
    });
    return {
      token: signToken({
        userId: user._id.toString(),
        clinicId: clinic._id.toString(),
        role: 'admin',
      }),
      user: toPublicUser(user),
      clinic: { id: clinic._id.toString(), name: clinic.name },
    };
  } catch (err) {
    // No transactions (keeps local/in-memory Mongo simple): clean up the orphan clinic.
    await Clinic.findByIdAndDelete(clinic._id);
    throw err;
  }
}

export async function login(input: LoginInput) {
  const user = await User.findOne({ email: input.email.toLowerCase() }).select('+passwordHash');
  const passwordOk = user ? await bcrypt.compare(input.password, user.passwordHash) : false;

  // Same message for every failure so attackers cannot learn which emails exist.
  if (!user || !passwordOk || !user.isActive) {
    throw new AppError(401, 'Invalid email or password');
  }

  const clinic = await Clinic.findById(user.clinicId);
  return {
    token: signToken({
      userId: user._id.toString(),
      clinicId: user.clinicId.toString(),
      role: user.role,
    }),
    user: toPublicUser(user),
    clinic: clinic ? { id: clinic._id.toString(), name: clinic.name } : null,
  };
}

export async function getMe(userId: string, clinicId: string) {
  const user = await User.findOne({ _id: userId, clinicId });
  if (!user) throw new AppError(401, 'Invalid or expired token');
  const clinic = await Clinic.findById(clinicId);
  return {
    user: toPublicUser(user),
    clinic: clinic
      ? {
          id: clinic._id.toString(),
          name: clinic.name,
          phone: clinic.phone,
          address: clinic.address,
          settings: { defaultConsultMinutes: clinic.settings?.defaultConsultMinutes ?? 10 },
        }
      : null,
  };
}
