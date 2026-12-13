import { Request, Response } from 'express';
import { fileSafe } from '../utils/csv';
import { dailyReportQuerySchema, rangeOf, trendQuerySchema } from '../schemas/report.schema';
import * as reportService from '../services/report.service';

export async function daily(req: Request, res: Response) {
  const { from, to } = rangeOf(dailyReportQuerySchema.parse(req.query));
  res.json({ report: await reportService.dailyReportFor(req.auth!, from, to) });
}

export async function trend(req: Request, res: Response) {
  const { days } = trendQuerySchema.parse(req.query);
  res.json({ trend: await reportService.trendReport(req.auth!.clinicId, days) });
}

/** Same query, same role limits as `daily`, but sent as a CSV file to save. */
export async function dailyCsv(req: Request, res: Response) {
  const { from, to } = rangeOf(dailyReportQuerySchema.parse(req.query));
  const report = await reportService.dailyReportFor(req.auth!, from, to);
  const csv = reportService.reportToCsv(report, req.auth!.role);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="clinicqueue-report-${fileSafe(report.from)}-to-${fileSafe(report.to)}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  // The BOM at the start makes Excel read the file as UTF-8 (so Urdu or accented names look right).
  res.send(`\uFEFF${csv}`);
}

export async function management(_req: Request, res: Response) {
  res.set('Cache-Control', 'no-store');
  res.json({ report: await reportService.managementReport(_req.auth!.clinicId) });
}

export async function managementCsv(_req: Request, res: Response) {
  const csv = await reportService.managementReportCsv(_req.auth!.clinicId);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename=clinicqueue-management-report.csv');
  res.setHeader('Cache-Control', 'no-store');
  res.send(`\uFEFF${csv}`);
}
