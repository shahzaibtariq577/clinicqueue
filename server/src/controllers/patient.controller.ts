import { Request, Response } from 'express';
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
