import bcrypt from 'bcryptjs';
import { isValidObjectId } from 'mongoose';
import { User, toPublicUser } from '../models/User';
import { CreateUserInput, UpdateUserInput } from '../schemas/user.schema';
import { AppError } from '../utils/AppError';
import { BCRYPT_COST } from './auth.service';

// Every query below filters by clinicId, which always comes from the JWT.

/** The staff list shape: the normal public user plus the consultation fee (doctors only). */
function toStaffUser(u: Parameters<typeof toPublicUser>[0] & { fee?: number | null }) {
  return { ...toPublicUser(u), fee: u.role === 'doctor' ? u.fee ?? null : null };
}

function assertId(id: string) {
  if (!isValidObjectId(id)) throw new AppError(404, 'User not found');
}

export async function listUsers(clinicId: string) {
  const users = await User.find({ clinicId }).sort({ createdAt: 1 });
  return users.map(toStaffUser);
}

export async function createUser(clinicId: string, input: CreateUserInput) {
  const email = input.email.toLowerCase();
  if (await User.exists({ email })) throw new AppError(409, 'Email already registered');

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
  const user = await User.create({
    clinicId,
    name: input.name,
    email,
    passwordHash,
    role: input.role,
    speciality: input.role === 'doctor' ? input.speciality : undefined,
    fee: input.role === 'doctor' ? input.fee : undefined,
  });
  return toStaffUser(user);
}

export async function updateUser(
  clinicId: string,
  actingUserId: string,
  id: string,
  input: UpdateUserInput
) {
  assertId(id);
  const user = await User.findOne({ _id: id, clinicId });
  if (!user) throw new AppError(404, 'User not found');

  if (input.isActive === false && user._id.toString() === actingUserId) {
    throw new AppError(400, 'You cannot deactivate your own account');
  }

  if (input.name !== undefined) user.name = input.name;
  if (input.speciality !== undefined) user.speciality = input.speciality;
  if (input.fee !== undefined) {
    if (user.role !== 'doctor') throw new AppError(400, 'Only doctors have a consultation fee');
    user.fee = input.fee;
  }
  if (input.isActive !== undefined) user.isActive = input.isActive;
  if (input.password !== undefined) {
    user.passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
    user.sessionVersion = (user.sessionVersion ?? 0) + 1;
  }
  await user.save();
  return toStaffUser(user);
}

export async function deactivateUser(clinicId: string, actingUserId: string, id: string) {
  return updateUser(clinicId, actingUserId, id, { isActive: false });
}
