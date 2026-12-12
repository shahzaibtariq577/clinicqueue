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
  });
  const changes = diffFields(flat(before), flat(clinic), ['name', 'phone', 'address', 'defaultConsultMinutes', 'doctorFee', 'workingHours']);
  await recordAudit(req.auth!, { action: 'clinic.settings_update', entityType: 'clinic', entityId: clinic.id, entityLabel: clinic.name, changes });
  res.json({ clinic });
}
