import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { on } from "@/server/core/events/bus";
import { notify, type Tone } from "@/server/core/notifications";
import { getSetting } from "@/server/core/settings";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { schools } from "@/server/core/platform/schema";
import { classes, sections } from "@/server/core/academics/schema";
import { guardianLinks, students } from "@/server/core/people/schema";
import { registerJob } from "@/server/jobs";
import { fmtDate } from "@/lib/dates";
import { requests, requestTypes } from "./schema";
import { handlersOf, KIND_LABEL, remindWaiting, STATUS_LABEL, type RequestStatus } from "./service";

const HI_STATUS: Partial<Record<RequestStatus, string>> = { in_review: "देखा जा रहा है", approved: "स्वीकृत", rejected: "अस्वीकृत", resolved: "हल हो गया" };

async function about(tx: Tx, schoolId: string, requestId: string) {
  const [x] = await tx
    .select({ r: requests, typeName: requestTypes.name, firstName: students.firstName, lastName: students.lastName, short: classes.shortName, section: sections.name })
    .from(requests)
    .innerJoin(requestTypes, eq(requestTypes.id, requests.typeId))
    .innerJoin(students, eq(students.id, requests.studentId))
    .leftJoin(sections, eq(sections.id, requests.sectionId))
    .leftJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(requests.schoolId, schoolId), eq(requests.id, requestId)));
  if (!x) return null;
  const name = [x.firstName, x.lastName].filter(Boolean).join(" ");
  return { ...x, name, label: x.short ? `${x.short}-${x.section}` : null };
}

async function tellHandlers(tx: Tx, schoolId: string, x: NonNullable<Awaited<ReturnType<typeof about>>>, title: string, body: string, tone: Tone = "info") {
  const who = await handlersOf(tx, schoolId, x.r);
  if (!who.userIds.length) return;
  await notify(
    tx,
    schoolId,
    who.userIds.map((userId) => ({ userId })),
    { audience: who.surface, type: "request.handler", title, body, tone, link: `/${who.surface}/requests/${x.r.id}`, data: { requestId: x.r.id } },
  );
}

async function tellFamily(tx: Tx, schoolId: string, x: NonNullable<Awaited<ReturnType<typeof about>>>, n: { title: string; body?: string; hi: { title: string; body?: string }; tone: Tone }) {
  const parents = await tx
    .select({ userId: guardianLinks.userId })
    .from(guardianLinks)
    .where(and(eq(guardianLinks.studentId, x.r.studentId), eq(guardianLinks.active, true)));
  await notify(
    tx,
    schoolId,
    parents.map((p) => ({ userId: p.userId, studentId: x.r.studentId })),
    { audience: "family", type: "request.status", title: n.title, body: n.body, hi: n.hi, tone: n.tone, link: `/family/requests/${x.r.id}`, data: { requestId: x.r.id } },
  );
}

/**
 * Doc: requests are routed to their handler, and "the parent is notified at every status
 * change". Replies reach the other side.
 */
on("RequestStatusChanged", "notifications.requests", async ({ tx, schoolId }, { requestId, status, reply }) => {
  const x = await about(tx, schoolId, requestId);
  if (!x) return;
  const subject = `${x.name}${x.label ? ` (${x.label})` : ""}`;
  if (reply) {
    if (reply.side === "family") await tellHandlers(tx, schoolId, x, `Reply on ${x.typeName.toLowerCase()}: ${subject}`, `${reply.by}: ${reply.text}`);
    else
      await tellFamily(tx, schoolId, x, {
        title: `Reply from the school on ${x.firstName}'s ${x.typeName.toLowerCase()}`,
        body: `${reply.by}: ${reply.text}`,
        hi: { title: `${x.firstName} के अनुरोध पर स्कूल का जवाब`, body: `${reply.by}: ${reply.text}` },
        tone: "info",
      });
    return;
  }
  const s = status as RequestStatus;
  if (s === "submitted") {
    await tellHandlers(tx, schoolId, x, `New ${x.typeName.toLowerCase()}: ${subject}`, x.r.summary, "warning");
    return;
  }
  if (s === "withdrawn") return;
  const what = `${x.firstName}'s ${KIND_LABEL[x.r.kind].toLowerCase()} request`;
  const note = x.r.decisionNote ? ` ${x.r.decisionNote}` : "";
  const leave = x.r.kind === "leave" && s === "approved" ? " Attendance will show Leave for those days." : "";
  const correction = x.r.kind === "profile_correction" && s === "approved" ? " The school has updated the profile." : "";
  await tellFamily(tx, schoolId, x, {
    title: `${STATUS_LABEL[s]}: ${what}`,
    body: `${x.r.summary}.${leave}${correction}${note}`.trim(),
    hi: { title: `${x.firstName} का अनुरोध: ${HI_STATUS[s] ?? STATUS_LABEL[s]}`, body: `${x.r.summary}.${note}`.trim() },
    tone: s === "approved" || s === "resolved" ? "success" : s === "rejected" ? "danger" : "info",
  });
});

/** Reminders for requests waiting longer than the school's limit (Settings). */
export async function sendRequestReminders(now = new Date(), onlySchoolIds?: string[]) {
  const list = await withSystem((tx) =>
    tx
      .select({ id: schools.id })
      .from(schools)
      .where(and(eq(schools.status, "active"), onlySchoolIds ? inArray(schools.id, onlySchoolIds) : undefined)),
  );
  let sent = 0;
  for (const s of list) {
    sent += await withTenant({ schoolId: s.id }, async (tx) => {
      if (!(await loadEnabledModules(tx, s.id)).has("requests")) return 0;
      const hours = await getSetting(tx, s.id, "requests.reminderAfterHours");
      if (!hours || hours <= 0) return 0;
      const due = await remindWaiting(tx, s.id, hours, now);
      for (const d of due) {
        if (!d.who.userIds.length) continue;
        await notify(
          tx,
          s.id,
          d.who.userIds.map((userId) => ({ userId })),
          {
            audience: d.who.surface,
            type: "request.reminder",
            title: `Still waiting: ${KIND_LABEL[d.request.kind].toLowerCase()} request for ${d.student}${d.label ? ` (${d.label})` : ""}`,
            body: `Raised ${fmtDate(d.request.createdAt, "short")} · ${d.request.summary}`,
            tone: "warning",
            link: `/${d.who.surface}/requests/${d.request.id}`,
            data: { requestId: d.request.id },
          },
        );
      }
      return due.length;
    });
  }
  return sent;
}

registerJob({ name: "requests.reminders", everyMinutes: 15, run: (now) => sendRequestReminders(now).then(() => undefined) });
