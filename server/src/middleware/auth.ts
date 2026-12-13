import { User, Role } from '../models/User';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { verifyToken } from '../utils/jwt';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: { userId: string; clinicId: string; role: Role; name?: string };
    }
  }
}

/**
 * Verifies the JWT, then re-checks the user in the database so that
 * deactivating a user takes effect immediately (not when the token expires).
 * clinicId and role are taken from the token/DB, never from the request.
 */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new AppError(401, 'Authentication required');
  }

  let payload;
  try {
    payload = verifyToken(header.slice(7));
  } catch {
    throw new AppError(401, 'Invalid or expired token');
  }

  const user = await User.findOne({
    _id: payload.userId,
    clinicId: payload.clinicId,
    isActive: true,
  }).select('role name sessionVersion');
  if (!user || (payload.sessionVersion ?? 0) !== (user.sessionVersion ?? 0)) throw new AppError(401, 'Invalid or expired token');

  req.auth = {
    userId: payload.userId,
    clinicId: payload.clinicId,
    role: user.role as Role,
    name: user.name,
  };
  next();
});
