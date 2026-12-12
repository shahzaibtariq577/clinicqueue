import { Request, Response } from 'express';
import { fileSafe } from '../utils/csv';
import { todayString } from '../utils/date';
import { listPatientsQuerySchema, profileListQuerySchema } from '../schemas/patient.schema';
import * as patientService from '../services/patient.service';
import * as profileService from '../services/patientProfile.service';
import { diffFields, recordAudit } from '../services/audit.service';

export async function list(req: Request, res: Response) {
  const query = listPatientsQuerySchema.parse(req.query);
  res.json(await patientService.listPatients(req.auth!.clinicId, query));
}

export async function get(req: Request, res: Response) {
  // Address and emergency contact are personal details: only admin and receptionist get them (the doctor does not).
  const detailed = req.auth!.role === 'admin' || req.auth!.role === 'receptionist';
  res.json({ patient: await patientService.getPatient(req.auth!.clinicId, req.params.id, detailed) });
}

export async function create(req: Request, res: Response) {
  const patient = await patientService.createPatient(req.auth!.clinicId, req.body);
  await recordAudit(req.auth!, { action: 'patient.create', entityType: 'patient', entityId: patient.id, entityLabel: patient.name });
  res.status(201).json({ patient });
}

export async function update(req: Request, res: Response) {
  const before = await patientService.getPatient(req.auth!.clinicId, req.params.id, true);
  const patient = await patientService.updatePatient(req.auth!.clinicId, req.params.id, req.body);
  const changes = diffFields(before, patient, ['name', 'age', 'gender']);
  // Personal details are not copied into the log: only the fact that they changed.
  if (before.phone !== patient.phone) changes.push({ field: 'phone', from: null, to: 'changed' });
  if (before.dateOfBirth !== patient.dateOfBirth) changes.push({ field: 'dateOfBirth', from: null, to: 'changed' });
  if (before.address !== patient.address) changes.push({ field: 'address', from: null, to: 'changed' });
  if (JSON.stringify(before.emergencyContact) !== JSON.stringify(patient.emergencyContact)) {
    changes.push({ field: 'emergencyContact', from: null, to: 'changed' });
  }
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

/** Groups of patients that share one phone number. Read only: nothing is merged. */
export async function duplicates(req: Request, res: Response) {
  res.json(await patientService.findDuplicateGroups(req.auth!.clinicId));
}

// ---------- Patient profile (admin + receptionist; prescriptions admin only, see the routes) ----------

export async function profile(req: Request, res: Response) {
  const data = await profileService.getProfile(req.auth!, req.params.id);
  // Opening a patient's profile is written to the activity log (who looked at whose record).
  await recordAudit(req.auth!, { action: 'patient.view', entityType: 'patient', entityId: data.patient.id, entityLabel: data.patient.name });
  res.json(data);
}

export async function profileVisits(req: Request, res: Response) {
  res.json(await profileService.listVisits(req.auth!, req.params.id, profileListQuerySchema.parse(req.query)));
}

export async function profilePrescriptions(req: Request, res: Response) {
  const query = profileListQuerySchema.parse(req.query);
  const data = await profileService.listPrescriptions(req.auth!, req.params.id, query);
  // Medical data: the first page being opened is logged (flipping pages is not logged again).
  if (query.page === 1) {
    await recordAudit(req.auth!, { action: 'patient.prescriptions_view', entityType: 'patient', entityId: req.params.id, entityLabel: data.patientName });
  }
  res.json(data);
}

export async function profilePayments(req: Request, res: Response) {
  res.json(await profileService.listPayments(req.auth!, req.params.id, profileListQuerySchema.parse(req.query)));
}
