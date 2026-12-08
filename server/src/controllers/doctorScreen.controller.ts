import { Request, Response } from 'express';
import * as visitService from '../services/visit.service';

export async function callNext(req: Request, res: Response) {
  res.json({ visit: await visitService.callNext(req.auth!) });
}
