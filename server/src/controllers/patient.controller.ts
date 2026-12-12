import { Request, Response } from 'express';
import { fileSafe } from '../utils/csv';
import { todayString } from '../utils/date';
import { listPatientsQuerySchema } from '../schemas/patient.schema';
import * as patientService from '../services/patient.service';
import { diffFields, recordAudit } from '../services/audit.service';

export async function list(req: Request, res: Response) {
  const { search } = listPatientsQuerySchema.parse(req.query);
  res.json({ patients: await patientService.listPatients(req.auth!.clinicId, search) });
}

export async function get(req: Request, res: Response) {
  res.json({ patient: await patientService.getPatient(req.auth!.clinicId, req.params.id) });
}

export async function create(req: Request, res: Response) {
  const patient = await patientService.createPatient(req.auth!.clinicId, req.body);
  await recordAudit(req.auth!, { action: 'patient.create', entityType: 'patient', entityId: patient.id, entityLabel: patient.name });
  res.status(201).json({ patient });
}

export async function update(req: Request, res: Response) {
  const before = await patientService.getPatient(req.auth!.clinicId, req.params.id);
  const patient = await patientService.updatePatient(req.auth!.clinicId, req.params.id, req.body);
  const changes = diffFields(before, patient, ['name', 'age', 'gender']);
  // The phone number itself is not copied into the log: only the fact that it changed.
  if (before.phone !== patient.phone) changes.push({ field: 'phone', from: null, to: 'changed' });
  await recordAudit(req.auth!, { action: 'patient.update', entityType: 'patient', entityId: patient.id, entityLabel: patient.name, changes });
  res.json({ patient });
}

/** The whole patient list as a CSV file to save (admin and receptionist, see the route). */
export async function exportCsv(req: Request, res: Response) {
  const csv = await patientService.patientsCsv(req.auth!.clinicId);
  await recordAudit(req.auth!, { action: 'patient.export', entityType: 'patient', entityLabel: 'Patient list (CSV)' });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="clinicqueue-patients-${fileSafe(todayString())}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  // The BOM at the start makes Excel read the file as UTF-8 (so Urdu or accented names look right).
  res.send(`\uFEFF${csv}`);
}
