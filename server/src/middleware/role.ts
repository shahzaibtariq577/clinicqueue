import { RequestHandler } from 'express';
import { Role } from '../models/User';
import { AppError } from '../utils/AppError';

/** Use after `authenticate`. */
export const requireRole =
  (...allowed: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.auth) throw new AppError(401, 'Authentication required');
    if (!allowed.includes(req.auth.role)) throw new AppError(403, 'Forbidden');
    next();
  };
