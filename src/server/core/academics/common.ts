import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { audit } from "@/server/core/audit";
import { AppError, Errors } from "@/server/core/http/errors";
import { academicSessions } from "./schema";

/** Who is changing the academic structure, and whether they may correct closed sessions. */
export type AcademicActor = { schoolId: string; userId: string; name: string; ip?: string | null; canEditClosed?: boolean };

/**
 * Every write to session-wise data goes through here: a closed session is
 * read-only unless the person holds `session.edit_closed` (and then the
 * change is flagged in the audit log).
 */
export async function ensureWritable(tx: Tx, actor: AcademicActor, sessionId: string) {
  const [session] = await tx
    .select()
    .from(academicSessions)
    .where(and(eq(academicSessions.schoolId, actor.schoolId), eq(academicSessions.id, sessionId)));
  if (!session) throw Errors.notFound("Academic session");
  if (session.status === "closed" && !actor.canEditClosed) throw Errors.sessionClosed();
  return session;
}

export async function record(
  tx: Tx,
  actor: AcademicActor,
  action: string,
  summary: string,
  extra: { entity?: string; entityId?: string; before?: unknown; after?: unknown; reason?: string; closed?: boolean } = {},
) {
  await audit(tx, {
    schoolId: actor.schoolId,
    actorId: actor.userId,
    actorName: actor.name,
    surface: "admin",
    action,
    entity: extra.entity ?? "academics",
    entityId: extra.entityId,
    summary: extra.closed ? `${summary} (closed session correction)` : summary,
    before: extra.before,
    after: extra.after,
    reason: extra.reason,
    ip: actor.ip,
  });
}

/** Turn a Postgres foreign-key / unique violation into a message a school office can act on. */
export function friendlyDbError(err: unknown, messages: { inUse?: string; duplicate?: string }): never {
  const code = (err as { code?: string; cause?: { code?: string } })?.cause?.code ?? (err as { code?: string })?.code;
  if (code === "23503" && messages.inUse) throw new AppError("IN_USE", messages.inUse, 409);
  if (code === "23505" && messages.duplicate) throw new AppError("DUPLICATE", messages.duplicate, 409);
  throw err;
}

export type Wing = "pre_primary" | "primary" | "middle" | "secondary" | "senior_secondary";

export const WINGS: { key: Wing; label: string }[] = [
  { key: "pre_primary", label: "Pre-primary" },
  { key: "primary", label: "Primary" },
  { key: "middle", label: "Middle" },
  { key: "secondary", label: "Secondary" },
  { key: "senior_secondary", label: "Senior secondary" },
];

/** The classes most Indian schools run, in order. */
export const STANDARD_CLASSES: { name: string; shortName: string; order: number; wing: Wing }[] = [
  { name: "Nursery", shortName: "Nur", order: 1, wing: "pre_primary" },
  { name: "LKG", shortName: "LKG", order: 2, wing: "pre_primary" },
  { name: "UKG", shortName: "UKG", order: 3, wing: "pre_primary" },
  ...Array.from({ length: 12 }, (_, i) => ({
    name: `Class ${i + 1}`,
    shortName: String(i + 1),
    order: 4 + i,
    wing: (i < 5 ? "primary" : i < 8 ? "middle" : i < 10 ? "secondary" : "senior_secondary") as Wing,
  })),
];

/** Subject presets (name → colour), offered as one-tap chips. */
export const SUBJECT_PRESETS: { name: string; code: string; color: string; wings: Wing[] }[] = [
  { name: "English", code: "ENG", color: "#2563eb", wings: ["pre_primary", "primary", "middle", "secondary", "senior_secondary"] },
  { name: "Hindi", code: "HIN", color: "#ea580c", wings: ["pre_primary", "primary", "middle", "secondary", "senior_secondary"] },
  { name: "Mathematics", code: "MAT", color: "#7c3aed", wings: ["primary", "middle", "secondary", "senior_secondary"] },
  { name: "Numbers", code: "NUM", color: "#7c3aed", wings: ["pre_primary"] },
  { name: "EVS", code: "EVS", color: "#16a34a", wings: ["pre_primary", "primary"] },
  { name: "Science", code: "SCI", color: "#059669", wings: ["middle", "secondary"] },
  { name: "Social Science", code: "SST", color: "#b45309", wings: ["middle", "secondary"] },
  { name: "Sanskrit", code: "SKT", color: "#db2777", wings: ["middle", "secondary"] },
  { name: "Computer", code: "CMP", color: "#0891b2", wings: ["primary", "middle", "secondary", "senior_secondary"] },
  { name: "Physics", code: "PHY", color: "#4f46e5", wings: ["senior_secondary"] },
  { name: "Chemistry", code: "CHE", color: "#0d9488", wings: ["senior_secondary"] },
  { name: "Biology", code: "BIO", color: "#15803d", wings: ["senior_secondary"] },
  { name: "Accountancy", code: "ACC", color: "#a16207", wings: ["senior_secondary"] },
  { name: "Business Studies", code: "BST", color: "#c2410c", wings: ["senior_secondary"] },
  { name: "Economics", code: "ECO", color: "#be123c", wings: ["senior_secondary"] },
  { name: "Physical Education", code: "PE", color: "#65a30d", wings: ["middle", "secondary", "senior_secondary"] },
  { name: "Art", code: "ART", color: "#e11d48", wings: ["pre_primary", "primary", "middle"] },
  { name: "Music", code: "MUS", color: "#9333ea", wings: ["pre_primary", "primary", "middle"] },
  { name: "General Knowledge", code: "GK", color: "#0284c7", wings: ["primary", "middle"] },
];

export const SECTION_LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"];

/** "2026-27" → "2027-28"; anything else gets a sensible name from the dates. */
export function nextSessionName(name: string, startYear: number) {
  const m = /^(\d{4})-(\d{2})$/.exec(name);
  const y = m ? Number(m[1]) + 1 : startYear;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}

export function shiftDate(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addYears(iso: string, years: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

/**
 * Enrollments that count as "in this section": the active ones during the year,
 * and — once a session is closed — everyone who finished the year there
 * (promoted, detained, completed, or left on the last day).
 */
export function heldInSection(e: { status: unknown; toDate: unknown }, sessionEnd: unknown) {
  return sql`(${e.status} in ('active', 'promoted', 'detained', 'completed') or (${e.status} = 'left' and ${e.toDate} >= ${sessionEnd}))`;
}
