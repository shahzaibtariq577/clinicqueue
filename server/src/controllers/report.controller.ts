import { Request, Response } from 'express';
import { dailyReportQuerySchema, rangeOf, trendQuerySchema } from '../schemas/report.schema';
import * as reportService from '../services/report.service';

export async function daily(req: Request, res: Response) {
  const { from, to } = rangeOf(dailyReportQuerySchema.parse(req.query));
  res.json({ report: await reportService.dailyReport(req.auth!.clinicId, from, to) });
}

export async function trend(req: Request, res: Response) {
  const { days } = trendQuerySchema.parse(req.query);
  res.json({ trend: await reportService.trendReport(req.auth!.clinicId, days) });
}
