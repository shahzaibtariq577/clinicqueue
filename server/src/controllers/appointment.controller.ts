import { Request, Response } from 'express';
import { listAppointmentsQuerySchema, slotsQuerySchema } from '../schemas/appointment.schema';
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

export async function slots(req: Request, res: Response) {
  const q = slotsQuerySchema.parse(req.query);
  res.json(await appointmentService.slots(req.auth!, q.doctorId, q.date, q.excludeId));
}

export async function reschedule(req: Request, res: Response) {
  const appointment = await appointmentService.reschedule(req.auth!, req.params.id, req.body);
  await recordAudit(req.auth!, { action: 'appointment.reschedule', entityType: 'appointment', entityId: appointment.id, entityLabel: `${appointment.date}` });
  res.json({ appointment });
}

export async function listWaiting(req: Request, res: Response) {
  res.json({ entries: await appointmentService.listWaiting(req.auth!) });
}

export async function addWaiting(req: Request, res: Response) {
  const entry = await appointmentService.addWaiting(req.auth!, req.body);
  await recordAudit(req.auth!, { action: 'appointment.waitlist_add', entityType: 'appointment', entityId: entry.id, entityLabel: req.body.date });
  res.status(201).json({ entry });
}

export async function removeWaiting(req: Request, res: Response) {
  await appointmentService.removeWaiting(req.auth!, req.params.id);
  await recordAudit(req.auth!, { action: 'appointment.waitlist_remove', entityType: 'appointment', entityId: req.params.id, entityLabel: 'Waiting list' });
  res.json({ ok: true });
}

export async function getSchedule(req: Request, res: Response) {
  res.json(await appointmentService.getSchedule(req.auth!, req.params.doctorId));
}

export async function saveSchedule(req: Request, res: Response) {
  const schedule = await appointmentService.saveSchedule(req.auth!, req.params.doctorId, req.body);
  await recordAudit(req.auth!, { action: 'appointment.schedule', entityType: 'appointment', entityId: req.params.doctorId, entityLabel: 'Doctor schedule' });
  res.json(schedule);
}
