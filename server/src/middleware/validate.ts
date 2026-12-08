import { RequestHandler } from 'express';
import { ZodTypeAny } from 'zod';

/** Validates and replaces req.body. ZodError is handled by errorHandler (400). */
export const validate =
  (schema: ZodTypeAny): RequestHandler =>
  (req, _res, next) => {
    req.body = schema.parse(req.body);
    next();
  };
