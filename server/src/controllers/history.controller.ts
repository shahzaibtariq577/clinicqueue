import { Request, Response } from 'express';
import * as historyService from '../services/history.service';

export async function get(req: Request, res: Response) {
  res.json({ history: await historyService.getPatientHistory(req.auth!.clinicId, req.params.id) });
}
