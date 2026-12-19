import type { Request } from 'express';
import type { Db } from './db.js';
import { prisma } from './db.js';
import { clientIp, userAgentOf } from './helpers.js';

export interface AuditEntry {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: unknown;
  req?: Request;
}

/** Append an immutable audit record. Pass `db` to participate in a transaction. */
export async function audit(entry: AuditEntry, db: Db = prisma): Promise<void> {
  const req = entry.req;
  const actorId = entry.actorId ?? req?.auth?.user.id ?? null;
  const actorRole = entry.actorRole ?? req?.auth?.user.roleKey ?? null;
  await db.auditLog.create({
    data: {
      actorId: actorId || null,
      actorRole: actorRole || null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      metadata: entry.metadata === undefined ? null : JSON.stringify(entry.metadata),
      ip: req ? clientIp(req) ?? null : null,
      userAgent: req ? userAgentOf(req) ?? null : null,
    },
  });
}
