import { Request, Response } from 'express';
import { recordAudit } from '../services/audit.service';
import * as authService from '../services/auth.service';
import { Role } from '../models/User';

export async function registerClinic(req: Request, res: Response) {
  res.status(201).json(await authService.registerClinic(req.body));
}

export async function login(req: Request, res: Response) {
  const result = await authService.login(req.body);
  await recordAudit(
    { userId: result.user.id, clinicId: result.user.clinicId, role: result.user.role as Role, name: result.user.name },
    { action: 'auth.login', entityType: 'auth', entityId: result.user.id, entityLabel: result.user.name }
  );
  res.json(result);
}

export async function me(req: Request, res: Response) {
  const { userId, clinicId } = req.auth!;
  res.json(await authService.getMe(userId, clinicId));
}
