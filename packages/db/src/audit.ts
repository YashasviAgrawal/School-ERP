import type { Prisma } from "./generated/prisma/client.js";
import type { Tx } from "./client.js";

/** Never written into the audit log, wherever they appear. */
const SECRET_KEYS = /pass(word)?|secret|token|otp|totp|hash|pin$/i;

type Json = Prisma.InputJsonValue;

function redactField(key: string, value: unknown) {
  return SECRET_KEYS.test(key) ? "[redacted]" : redact(value);
}

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactField(k, v)]));
  }
  return value;
}

/**
 * Only what changed: for two objects, the keys whose values differ, as
 * { before, after }. Secrets are replaced by "[redacted]".
 */
export function changes(before: Record<string, unknown> | null | undefined, after: Record<string, unknown> | null | undefined) {
  if (!before || !after) return { before: before ? redact(before) : null, after: after ? redact(after) : null };
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const k of keys) {
    if (k === "updatedAt") continue;
    // compare the real values (a changed password shows as changed), record the redacted ones
    if (JSON.stringify(redact(before[k])) !== JSON.stringify(redact(after[k]))) {
      b[k] = redactField(k, before[k]);
      a[k] = redactField(k, after[k]);
    }
  }
  return { before: b, after: a };
}

export type AuditEntry = {
  action: string;
  entity: string;
  entityId?: string | null;
  /** who or what the entry is about, in words (kept whole; before/after keep only what changed) */
  subject?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  actorId?: string | null;
  actorType?: "user" | "platform" | "system";
  ip?: string | null;
  requestId?: string | null;
};

/**
 * Record a sensitive action in the school's audit log, inside the same
 * transaction as the change (so both happen or neither does).
 */
export async function audit(tx: Tx, schoolId: string, e: AuditEntry) {
  const diff = changes(e.before, e.after);
  return tx.auditLog.create({
    data: {
      schoolId,
      action: e.action,
      entity: e.entity,
      entityId: e.entityId ?? null,
      subject: e.subject ?? null,
      before: (diff.before ?? undefined) as Json | undefined,
      after: (diff.after ?? undefined) as Json | undefined,
      actorId: e.actorId ?? null,
      actorType: e.actorType ?? "user",
      ip: e.ip ?? null,
      requestId: e.requestId ?? null,
    },
  });
}
