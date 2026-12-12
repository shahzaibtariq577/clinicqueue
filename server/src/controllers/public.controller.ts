import { Request, Response } from 'express';
import * as trackingService from '../services/tracking.service';

export async function track(req: Request, res: Response) {
  const data = await trackingService.getPublicTracking(req.params.trackingId);
  res.set('Cache-Control', 'no-store');
  res.json(data);
}

export async function display(req: Request, res: Response) {
  const data = await trackingService.getWaitingRoomDisplay(req.params.clinicId);
  res.set('Cache-Control', 'no-store');
  res.json(data);
}
