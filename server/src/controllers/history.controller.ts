import { Request, Response } from 'express';
import { historyQuerySchema } from '../schemas/patient.schema';
import * as historyService from '../services/history.service';

export async function get(req: Request, res: Response) {
  const query = historyQuerySchema.parse(req.query);
  res.json(await historyService.getPatientHistory(req.auth!, req.params.id, query));
}
