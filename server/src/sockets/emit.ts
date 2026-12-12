import { IVisit } from '../models/Visit';
import { snapshotsAfterChange } from '../services/tracking.service';
import { clinicRoom, displayRoom, getIo, visitRoom } from './io';

type ChangedVisit = Pick<IVisit, 'clinicId' | 'doctorId' | 'date' | 'trackingId' | 'tokenNumber' | 'status'> & {
  id?: string;
};

/**
 * Call this after a token is created or its status changes.
 *  - queue:updated -> every staff member of that clinic (they reload the list)
 *  - visit:updated -> the changed patient and everyone still waiting with that doctor
 * A problem here must never make the API request fail, so errors are only logged (message only).
 */
export async function notifyVisitChanged(visit: ChangedVisit): Promise<void> {
  const io = getIo();
  if (!io) return;
  try {
    io.to(clinicRoom(String(visit.clinicId))).emit('queue:updated', {
      visitId: visit.id ?? null,
      status: visit.status,
    });
    io.to(displayRoom(String(visit.clinicId))).emit('display:updated', { updatedAt: new Date().toISOString() });
    const snapshots = await snapshotsAfterChange(visit);
    for (const s of snapshots) io.to(visitRoom(s.trackingId)).emit('visit:updated', s.data);
  } catch (err) {
    console.error('Socket notify failed:', err instanceof Error ? err.message : 'unknown');
  }
}
