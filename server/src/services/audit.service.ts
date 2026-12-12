import { FilterQuery, Types } from 'mongoose';
import { z } from 'zod';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
  AuditAction,
  AuditEntity,
  AuditLog,
  IAuditChange,
  IAuditLog,
} from '../models/AuditLog';
import { Role } from '../models/User';

export interface AuditActor {
  userId: string;
  clinicId: string;
  role: Role;
  name?: string;
}

export interface AuditEntry {
  action: AuditAction;
  entityType: AuditEntity;
  entityId?: string;
  entityLabel?: string;
  changes?: IAuditChange[];
}

type Scalar = string | number | boolean | null | undefined;

const clip = (v: Scalar): string | number | boolean | null => {
  if (v === undefined || v === null) return null;
  return typeof v === 'string' && v.length > 200 ? `${v.slice(0, 200)}…` : v;
};

/**
 * Compares the listed fields only, so a password hash, token or medical note can never end up in the log
 * by accident: a field that is not named here is never read.
 */
export function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: readonly string[]
): IAuditChange[] {
  const changes: IAuditChange[] = [];
  for (const field of fields) {
    const a = before[field];
    const b = after[field];
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue;
    // Objects and lists (like working hours) are noted as "changed" rather than dumped into the log.
    const simple = (v: unknown) => v === null || v === undefined || ['string', 'number', 'boolean'].includes(typeof v);
    changes.push(
      simple(a) && simple(b)
        ? { field, from: clip(a as Scalar), to: clip(b as Scalar) }
        : { field, from: null, to: 'changed' }
    );
  }
  return changes;
}

/**
 * Writes one entry to the activity log. It NEVER throws: if the log cannot be written,
 * the real action (a payment, a prescription...) must still succeed. The failure is printed for the server owner.
 */
export async function recordAudit(actor: AuditActor, entry: AuditEntry): Promise<void> {
  try {
    await AuditLog.create({
      clinicId: new Types.ObjectId(actor.clinicId),
      actorId: new Types.ObjectId(actor.userId),
      actorName: actor.name || 'Unknown',
      actorRole: actor.role,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      entityLabel: entry.entityLabel?.slice(0, 200),
      changes: entry.changes ?? [],
    });
  } catch (err) {
    console.error('Could not write activity log:', err);
  }
}

// ---------- Reading the log (admin only, see the route) ----------

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const listAuditQuerySchema = z.object({
  entityType: z.enum(AUDIT_ENTITIES).optional(),
  action: z.enum(AUDIT_ACTIONS).optional(),
  actorId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  entityId: z.string().max(40).optional(),
  from: day.optional(),
  to: day.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type ListAuditQuery = z.infer<typeof listAuditQuerySchema>;

const PAGE_SIZE = 25;
// Pakistan has no daylight saving, so a clinic day is a fixed +05:00 window.
const dayStart = (d: string) => new Date(`${d}T00:00:00+05:00`);
const dayEnd = (d: string) => new Date(`${d}T23:59:59.999+05:00`);

export async function listAudit(clinicId: string, q: ListAuditQuery) {
  const filter: FilterQuery<IAuditLog> = { clinicId: new Types.ObjectId(clinicId) };
  if (q.entityType) filter.entityType = q.entityType;
  if (q.action) filter.action = q.action;
  if (q.actorId) filter.actorId = new Types.ObjectId(q.actorId);
  if (q.entityId) filter.entityId = q.entityId;
  if (q.from || q.to) {
    filter.createdAt = {
      ...(q.from ? { $gte: dayStart(q.from) } : {}),
      ...(q.to ? { $lte: dayEnd(q.to) } : {}),
    };
  }

  const [total, rows] = await Promise.all([
    AuditLog.countDocuments(filter),
    AuditLog.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .lean(),
  ]);

  return {
    page: q.page,
    pageSize: PAGE_SIZE,
    total,
    logs: rows.map((r) => ({
      id: String(r._id),
      createdAt: r.createdAt,
      actorId: String(r.actorId),
      actorName: r.actorName,
      actorRole: r.actorRole,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId ?? null,
      entityLabel: r.entityLabel ?? null,
      changes: r.changes ?? [],
    })),
  };
}
