import { Request, Response } from 'express';
import { listVisitsQuerySchema } from '../schemas/visit.schema';
import * as visitService from '../services/visit.service';

export async function create(req: Request, res: Response) {
  res.status(201).json({ visit: await visitService.createVisit(req.auth!, req.body) });
}

export async function list(req: Request, res: Response) {
  const query = listVisitsQuerySchema.parse(req.query);
  res.json({ visits: await visitService.listVisits(req.auth!, query) });
}

export async function changeStatus(req: Request, res: Response) {
  res.json({ visit: await visitService.changeStatus(req.auth!, req.params.id, req.body.status) });
}

export async function updateNotes(req: Request, res: Response) {
  res.json({ visit: await visitService.updateNotes(req.auth!, req.params.id, req.body.notes) });
}
