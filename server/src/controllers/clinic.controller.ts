import { Request, Response } from 'express';
import { diffFields, recordAudit } from '../services/audit.service';
import * as clinicService from '../services/clinic.service';

export async function getSettings(req: Request, res: Response) {
  res.json({ clinic: await clinicService.getClinicSettings(req.auth!.clinicId) });
}

export async function updateSettings(req: Request, res: Response) {
  const before = await clinicService.getClinicSettings(req.auth!.clinicId);
  const clinic = await clinicService.updateClinicSettings(req.auth!.clinicId, req.body);
  const flat = (c: typeof clinic) => ({
    name: c.name,
    phone: c.phone,
    address: c.address,
    defaultConsultMinutes: c.settings.defaultConsultMinutes,
    doctorFee: c.settings.doctorFee,
    workingHours: c.settings.workingHours,
    logoUrl: c.settings.logoUrl, currency: c.settings.currency, timezone: c.settings.timezone, appointmentLeadDays: c.settings.appointmentLeadDays,
    receiptFooter: c.settings.receiptFooter, prescriptionFooter: c.settings.prescriptionFooter, notifications: c.settings.notifications,
  });
  const changes = diffFields(flat(before), flat(clinic), ['name', 'phone', 'address', 'defaultConsultMinutes', 'doctorFee', 'workingHours', 'logoUrl', 'currency', 'timezone', 'appointmentLeadDays', 'receiptFooter', 'prescriptionFooter', 'notifications']);
  await recordAudit(req.auth!, { action: 'clinic.settings_update', entityType: 'clinic', entityId: clinic.id, entityLabel: clinic.name, changes });
  res.json({ clinic });
}
