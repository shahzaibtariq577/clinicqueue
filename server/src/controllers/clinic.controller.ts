import { Request, Response } from 'express';
import * as clinicService from '../services/clinic.service';

export async function getSettings(req: Request, res: Response) {
  res.json({ clinic: await clinicService.getClinicSettings(req.auth!.clinicId) });
}

export async function updateSettings(req: Request, res: Response) {
  res.json({ clinic: await clinicService.updateClinicSettings(req.auth!.clinicId, req.body) });
}
