import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/server/db/client";
import { withTenant, withUser } from "@/server/db/tenant";
import { users } from "@/server/core/identity/schema";
import { guardianLinks } from "@/server/core/people/schema";
import { schools } from "@/server/core/platform/schema";
import { audit } from "@/server/core/audit";
import { Errors } from "@/server/core/http/errors";
import { PRIVACY_NOTICE_VERSION, privacyNotice, type NoticeContact, type NoticeLanguage } from "./notice";

/**
 * The schools a family login can see: only those holding one of the students
 * in the token's scope. A branded app's token carries only that school's
 * children, so its notice names that school alone.
 */
export async function noticeSchools(userId: string, studentIds: string[]) {
  if (!studentIds.length) return [];
  const links = await withUser(userId, (tx) =>
    tx.select({ schoolId: guardianLinks.schoolId }).from(guardianLinks).where(and(eq(guardianLinks.userId, userId), inArray(guardianLinks.studentId, studentIds))),
  );
  const ids = [...new Set(links.map((l) => l.schoolId))];
  if (!ids.length) return [];
  const rows = await db.select({ id: schools.id, name: schools.name, phone: schools.phone, email: schools.email }).from(schools).where(inArray(schools.id, ids));
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

export type NoticeStatus = { version: string; acknowledged: boolean; acknowledgedAt: Date | null };

export async function noticeStatus(userId: string): Promise<NoticeStatus> {
  const [u] = await db.select({ v: users.privacyNoticeVersion, at: users.privacyAcceptedAt }).from(users).where(eq(users.id, userId));
  const acknowledged = u?.v === PRIVACY_NOTICE_VERSION;
  return { version: PRIVACY_NOTICE_VERSION, acknowledged, acknowledgedAt: acknowledged ? u!.at : null };
}

/** The notice for this login, in the asked language (or the parent's own). */
export async function noticeFor(userId: string, studentIds: string[], language?: NoticeLanguage) {
  const [u] = await db.select({ lang: users.preferredLanguage }).from(users).where(eq(users.id, userId));
  const list = await noticeSchools(userId, studentIds);
  const contacts: NoticeContact[] = list.map((s) => ({ school: s.name, phone: s.phone, email: s.email }));
  return privacyNotice(language ?? u?.lang ?? "en", contacts);
}

/**
 * Record that the parent read this version of the notice. Each school the
 * parent sees gets its own audit entry, so the school can show when its
 * parents were told.
 */
export async function acknowledgeNotice(userId: string, studentIds: string[], version: string, meta: { surface: string; ip?: string | null }) {
  if (version !== PRIVACY_NOTICE_VERSION) throw Errors.validation("This privacy notice has been updated. Please read the new one.");
  const at = new Date();
  const [u] = await db
    .update(users)
    .set({ privacyNoticeVersion: version, privacyAcceptedAt: at })
    .where(eq(users.id, userId))
    .returning({ name: users.name });
  for (const school of await noticeSchools(userId, studentIds)) {
    await withTenant({ schoolId: school.id, userId }, (tx) =>
      audit(tx, {
        schoolId: school.id,
        actorId: userId,
        actorName: u?.name ?? null,
        surface: meta.surface,
        action: "privacy.acknowledged",
        entity: "user",
        entityId: userId,
        summary: `Read the privacy notice (version ${version})`,
        after: { version },
        ip: meta.ip ?? null,
      }),
    );
  }
  return { version, acknowledged: true, acknowledgedAt: at };
}
