import { Request, Response } from 'express';
import { dailyReportQuerySchema } from '../schemas/report.schema';
import * as reportService from '../services/report.service';

export async function daily(req: Request, res: Response) {
  const { date } = dailyReportQuerySchema.parse(req.query);
  res.json({ report: await reportService.dailyReport(req.auth!.clinicId, date) });
}
