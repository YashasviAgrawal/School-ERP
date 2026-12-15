import type { Request } from "express";
import { audit } from "@erp/db";
import type { SchoolAccess } from "../auth/access";
import type { Tx } from "../db/db.module";

/** The signed-in school member and where the request came from, for audit entries. */
export type SchoolCtx = { who: SchoolAccess; ip: string | null; requestId: string | null };

export function schoolCtx(who: SchoolAccess, req: Request): SchoolCtx {
  const id = (req as { id?: unknown }).id;
  return { who, ip: req.ip ?? null, requestId: typeof id === "string" ? id : null };
}

export type AuditInput = {
  action: string;
  entity: string;
  entityId?: string;
  subject?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
};

/** An audit entry by the signed-in member, in the same transaction as the change. */
export function auditBy(tx: Tx, c: SchoolCtx, e: AuditInput) {
  return audit(tx, c.who.schoolId, { ...e, actorId: c.who.userId, actorType: "user", ip: c.ip, requestId: c.requestId });
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A Date from the database's DATE column as YYYY-MM-DD (no time zone shift). */
export const isoDay = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
/** YYYY-MM-DD to the Date Prisma writes to a DATE column. */
export const dayDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);
