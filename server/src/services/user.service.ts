import bcrypt from 'bcryptjs';
import { isValidObjectId } from 'mongoose';
import { User, toPublicUser } from '../models/User';
import { CreateUserInput, UpdateUserInput } from '../schemas/user.schema';
import { AppError } from '../utils/AppError';
import { BCRYPT_COST } from './auth.service';

// Every query below filters by clinicId, which always comes from the JWT.

function assertId(id: string) {
  if (!isValidObjectId(id)) throw new AppError(404, 'User not found');
}

export async function listUsers(clinicId: string) {
  const users = await User.find({ clinicId }).sort({ createdAt: 1 });
  return users.map(toPublicUser);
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
  });
  return toPublicUser(user);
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
  if (input.isActive !== undefined) user.isActive = input.isActive;
  if (input.password !== undefined) {
    user.passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
  }
  await user.save();
  return toPublicUser(user);
}

export async function deactivateUser(clinicId: string, actingUserId: string, id: string) {
  return updateUser(clinicId, actingUserId, id, { isActive: false });
}
