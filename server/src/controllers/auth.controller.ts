import { Request, Response } from 'express';
import * as authService from '../services/auth.service';

export async function registerClinic(req: Request, res: Response) {
  res.status(201).json(await authService.registerClinic(req.body));
}

export async function login(req: Request, res: Response) {
  res.json(await authService.login(req.body));
}

export async function me(req: Request, res: Response) {
  const { userId, clinicId } = req.auth!;
  res.json(await authService.getMe(userId, clinicId));
}
