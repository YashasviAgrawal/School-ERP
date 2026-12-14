import { and, eq, inArray } from "drizzle-orm";
import { withSystem, withTenant } from "@/server/db/tenant";
import { on } from "@/server/core/events/bus";
import { notify } from "@/server/core/notifications";
import { getSetting } from "@/server/core/settings";
import { schools } from "@/server/core/platform/schema";
import { registerJob } from "@/server/jobs";
import { announcementReads, announcements } from "./schema";
import { publishDue } from "./service";

function preview(body: string) {
  const line = body.replace(/\s+/g, " ").trim();
  return line.length > 140 ? `${line.slice(0, 137)}…` : line;
}

/**
 * Doc: AnnouncementPublished → push to the audience, or SMS too when it is urgent and the
 * school allows it. Parents get one alert each, opening the notice on the right child.
 */
on("AnnouncementPublished", "notifications.announcement", async ({ tx, schoolId }, { announcementId }) => {
  const [a] = await tx.select().from(announcements).where(and(eq(announcements.schoolId, schoolId), eq(announcements.id, announcementId)));
  if (!a || a.withdrawnAt) return;
  const sms = a.urgent && (await getSetting(tx, schoolId, "announcements.smsForUrgent"));
  const readers = await tx.select().from(announcementReads).where(eq(announcementReads.announcementId, announcementId));
  const title = a.urgent ? `Urgent: ${a.title}` : a.title;
  const hi = { title: a.urgent ? `ज़रूरी सूचना: ${a.title}` : `सूचना: ${a.title}`, body: preview(a.body) };
  const family = readers.filter((r) => r.role === "family");
  const staff = readers.filter((r) => r.role === "staff");
  if (family.length)
    await notify(
      tx,
      schoolId,
      family.map((r) => ({ userId: r.userId, studentId: r.studentIds[0] ?? null })),
      { audience: "family", type: "announcement.published", title, body: preview(a.body), hi, link: `/family/notices/${a.id}`, tone: a.urgent ? "danger" : "info", sms, important: a.urgent, data: { announcementId: a.id } },
    );
  if (staff.length)
    await notify(
      tx,
      schoolId,
      staff.map((r) => ({ userId: r.userId })),
      { audience: "teacher", type: "announcement.published", title, body: preview(a.body), hi, link: `/teacher/announcements/${a.id}`, tone: a.urgent ? "danger" : "info", sms, important: a.urgent, data: { announcementId: a.id } },
    );
});

/** Scheduled notices go out at their time. */
export async function publishScheduled(now = new Date(), onlySchoolIds?: string[]) {
  const list = await withSystem((tx) =>
    tx
      .select({ id: schools.id })
      .from(schools)
      .where(and(eq(schools.status, "active"), onlySchoolIds ? inArray(schools.id, onlySchoolIds) : undefined)),
  );
  let sent = 0;
  for (const s of list) sent += await withTenant({ schoolId: s.id }, (tx) => publishDue(tx, s.id, now));
  return sent;
}

registerJob({ name: "announcements.scheduled", everyMinutes: 1, run: (now) => publishScheduled(now).then(() => undefined) });
