import { Request, Response } from 'express';
import { listAppointmentsQuerySchema } from '../schemas/appointment.schema';
import { recordAudit } from '../services/audit.service';
import * as appointmentService from '../services/appointment.service';

export async function book(req: Request, res: Response) {
  const appointment = await appointmentService.book(req.auth!, req.body);
  await recordAudit(req.auth!, { action: 'appointment.book', entityType: 'appointment', entityId: appointment.id, entityLabel: `${appointment.date}` });
  res.status(201).json({ appointment });
}

export async function list(req: Request, res: Response) {
  const query = listAppointmentsQuerySchema.parse(req.query);
  res.json({ appointments: await appointmentService.list(req.auth!, query) });
}

export async function cancel(req: Request, res: Response) {
  const appointment = await appointmentService.cancel(req.auth!, req.params.id);
  await recordAudit(req.auth!, { action: 'appointment.cancel', entityType: 'appointment', entityId: appointment.id, entityLabel: `${appointment.date}` });
  res.json({ appointment });
}

export async function checkIn(req: Request, res: Response) {
  const result = await appointmentService.checkIn(req.auth!, req.params.id);
  await recordAudit(req.auth!, { action: 'appointment.check_in', entityType: 'appointment', entityId: result.appointment.id, entityLabel: `Token #${result.visit.tokenNumber}` });
  res.status(201).json(result);
}

export async function listForPatient(req: Request, res: Response) {
  res.json({ appointments: await appointmentService.listForPatient(req.auth!, req.params.id) });
}
