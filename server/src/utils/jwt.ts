import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { Role } from '../models/User';

export interface AuthPayload {
  userId: string;
  clinicId: string;
  role: Role;
  sessionVersion?: number;
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

/** Throws if the token is invalid, expired or malformed. */
export function verifyToken(token: string): AuthPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
  if (!decoded.userId || !decoded.clinicId || !decoded.role) {
    throw new Error('Malformed token payload');
  }
  return { userId: decoded.userId, clinicId: decoded.clinicId, role: decoded.role, sessionVersion: Number(decoded.sessionVersion ?? 0) };
}
