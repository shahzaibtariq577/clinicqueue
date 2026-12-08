import { Request, Response } from 'express';
import * as userService from '../services/user.service';

export async function list(req: Request, res: Response) {
  res.json({ users: await userService.listUsers(req.auth!.clinicId) });
}

export async function create(req: Request, res: Response) {
  res.status(201).json({ user: await userService.createUser(req.auth!.clinicId, req.body) });
}

export async function update(req: Request, res: Response) {
  const { clinicId, userId } = req.auth!;
  res.json({ user: await userService.updateUser(clinicId, userId, req.params.id, req.body) });
}

export async function deactivate(req: Request, res: Response) {
  const { clinicId, userId } = req.auth!;
  res.json({ user: await userService.deactivateUser(clinicId, userId, req.params.id) });
}
