import { Request, Response } from 'express';
import * as doctorService from '../services/doctor.service';

export async function list(req: Request, res: Response) {
  res.json({ doctors: await doctorService.listDoctors(req.auth!.clinicId) });
}
