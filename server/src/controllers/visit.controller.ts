import { Request, Response } from 'express';
import { listVisitsQuerySchema } from '../schemas/visit.schema';
import { recordAudit } from '../services/audit.service';
import * as visitService from '../services/visit.service';

export async function create(req: Request, res: Response) {
  const visit = await visitService.createVisit(req.auth!, req.body);
  await recordAudit(req.auth!, { action: 'visit.create', entityType: 'visit', entityId: visit.id, entityLabel: `Token #${visit.tokenNumber}` });
  res.status(201).json({ visit });
}

export async function list(req: Request, res: Response) {
  const query = listVisitsQuerySchema.parse(req.query);
  res.json({ visits: await visitService.listVisits(req.auth!, query) });
}

export async function changeStatus(req: Request, res: Response) {
  const visit = await visitService.changeStatus(req.auth!, req.params.id, req.body.status);
  await recordAudit(req.auth!, {
    action: 'visit.status_change',
    entityType: 'visit',
    entityId: visit.id,
    entityLabel: `Token #${visit.tokenNumber}`,
    changes: [{ field: 'status', from: null, to: req.body.status }],
  });
  res.json({ visit });
}

export async function updateConsultation(req: Request, res: Response) {
  const visit = await visitService.updateConsultation(req.auth!, req.params.id, req.body);
  await recordAudit(req.auth!, { action: 'visit.consultation_update', entityType: 'visit', entityId: visit.id, entityLabel: `Token #${visit.tokenNumber}` });
  res.json({ visit });
}

export async function updateNotes(req: Request, res: Response) {
  const visit = await visitService.updateNotes(req.auth!, req.params.id, req.body.notes);
  // Consultation notes are medical text: the log only records that they were edited.
  await recordAudit(req.auth!, { action: 'visit.notes_update', entityType: 'visit', entityId: visit.id, entityLabel: `Token #${visit.tokenNumber}` });
  res.json({ visit });
}

export async function history(req: Request, res: Response) {
  res.json(await visitService.getQueueHistory(req.auth!, req.params.id));
}

export async function reorder(req: Request, res: Response) {
  const visit = await visitService.reorderWaitingVisit(req.auth!, req.params.id, req.body.direction, req.body.reason);
  res.json({ visit });
}

export async function transfer(req: Request, res: Response) {
  const visit = await visitService.transferWaitingVisit(req.auth!, req.params.id, req.body.doctorId, req.body.reason);
  res.json({ visit });
}

export async function priority(req: Request, res: Response) {
  const visit = await visitService.setVisitPriority(req.auth!, req.params.id, req.body.priority, req.body.reason);
  res.json({ visit });
}
