import { Request, Response } from 'express';
import { fileSafe } from '../utils/csv';
import { todayString } from '../utils/date';
import { listPatientsQuerySchema } from '../schemas/patient.schema';
import * as patientService from '../services/patient.service';

export async function list(req: Request, res: Response) {
  const { search } = listPatientsQuerySchema.parse(req.query);
  res.json({ patients: await patientService.listPatients(req.auth!.clinicId, search) });
}

export async function get(req: Request, res: Response) {
  res.json({ patient: await patientService.getPatient(req.auth!.clinicId, req.params.id) });
}

export async function create(req: Request, res: Response) {
  res.status(201).json({ patient: await patientService.createPatient(req.auth!.clinicId, req.body) });
}

export async function update(req: Request, res: Response) {
  res.json({ patient: await patientService.updatePatient(req.auth!.clinicId, req.params.id, req.body) });
}

/** The whole patient list as a CSV file to save (admin and receptionist, see the route). */
export async function exportCsv(req: Request, res: Response) {
  const csv = await patientService.patientsCsv(req.auth!.clinicId);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="clinicqueue-patients-${fileSafe(todayString())}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  // The BOM at the start makes Excel read the file as UTF-8 (so Urdu or accented names look right).
  res.send(`\uFEFF${csv}`);
}
