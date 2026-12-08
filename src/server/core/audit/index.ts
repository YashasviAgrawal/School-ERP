import type { Tx } from "@/server/db/client";
import { auditLogs } from "./schema";

export type AuditEntry = {
  schoolId: string | null;
  actorId?: string | null;
  actorName?: string | null;
  surface?: string;
  action: string;
  entity?: string;
  entityId?: string;
  summary?: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  ip?: string | null;
};

/** Append to the audit log inside the caller's transaction. */
export async function audit(tx: Tx, e: AuditEntry) {
  await tx.insert(auditLogs).values({
    schoolId: e.schoolId,
    actorId: e.actorId ?? null,
    actorName: e.actorName ?? null,
    surface: e.surface,
    action: e.action,
    entity: e.entity,
    entityId: e.entityId,
    summary: e.summary,
    before: e.before ?? null,
    after: e.after ?? null,
    reason: e.reason,
    ip: e.ip ?? null,
  });
}
