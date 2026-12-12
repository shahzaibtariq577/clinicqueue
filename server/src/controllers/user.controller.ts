import { Request, Response } from 'express';
import { User } from '../models/User';
import { isObjectId } from '../utils/objectId';
import { diffFields, recordAudit } from '../services/audit.service';
import * as userService from '../services/user.service';

export async function list(req: Request, res: Response) {
  res.json({ users: await userService.listUsers(req.auth!.clinicId) });
}

export async function create(req: Request, res: Response) {
  const user = await userService.createUser(req.auth!.clinicId, req.body);
  await recordAudit(req.auth!, { action: 'user.create', entityType: 'user', entityId: user.id, entityLabel: `${user.name} (${user.role})` });
  res.status(201).json({ user });
}

export async function update(req: Request, res: Response) {
  const { clinicId, userId } = req.auth!;
  // A malformed id is left for the service, which answers 404 as before.
  const before = isObjectId(req.params.id)
    ? await User.findOne({ _id: req.params.id, clinicId }).select('name speciality fee isActive').lean()
    : null;
  const user = await userService.updateUser(clinicId, userId, req.params.id, req.body);
  const changes = diffFields(before ?? {}, user, ['name', 'speciality', 'fee', 'isActive']);
  // A new password is never stored in the log: only the fact that it was reset.
  if (req.body.password !== undefined) changes.push({ field: 'password', from: null, to: 'reset' });
  await recordAudit(req.auth!, { action: 'user.update', entityType: 'user', entityId: user.id, entityLabel: `${user.name} (${user.role})`, changes });
  res.json({ user });
}

export async function deactivate(req: Request, res: Response) {
  const { clinicId, userId } = req.auth!;
  const user = await userService.deactivateUser(clinicId, userId, req.params.id);
  await recordAudit(req.auth!, { action: 'user.deactivate', entityType: 'user', entityId: user.id, entityLabel: `${user.name} (${user.role})` });
  res.json({ user });
}
