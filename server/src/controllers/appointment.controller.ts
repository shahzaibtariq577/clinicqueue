import { Request, Response } from 'express';
import { listAppointmentsQuerySchema } from '../schemas/appointment.schema';
import * as appointmentService from '../services/appointment.service';

export async function book(req: Request, res: Response) {
  res.status(201).json({ appointment: await appointmentService.book(req.auth!, req.body) });
}

export async function list(req: Request, res: Response) {
  const query = listAppointmentsQuerySchema.parse(req.query);
  res.json({ appointments: await appointmentService.list(req.auth!, query) });
}

export async function cancel(req: Request, res: Response) {
  res.json({ appointment: await appointmentService.cancel(req.auth!, req.params.id) });
}

export async function checkIn(req: Request, res: Response) {
  res.status(201).json(await appointmentService.checkIn(req.auth!, req.params.id));
}

export async function listForPatient(req: Request, res: Response) {
  res.json({ appointments: await appointmentService.listForPatient(req.auth!, req.params.id) });
}
