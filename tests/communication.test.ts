/**
 * Module 10 — announcements (audiences, scheduling, read and acknowledged counts, urgent
 * SMS), parent requests (routing, status flow, LeaveApproved and ProfileCorrectionApproved,
 * reminders) and the notification centre (mute, language, inbox REST).
 * Acceptance: the doc's "One day, end to end" steps 3–4 (leave raised by a parent, approved
 * by the class teacher, Absent becomes Leave and tomorrow is pre-filled).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { observe } from "./helpers/contract";
import { NextRequest } from "next/server";
import { sqlClient, type Tx } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { schoolModules, schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { outboxEvents } from "@/server/core/events/schema";
import { notificationDeliveries, notifications } from "@/server/core/notifications/schema";
import { categoryOf, getPreferences, savePreferences } from "@/server/core/notifications";
import { userRoles } from "@/server/core/rbac/schema";
import { seedDefaultRoles } from "@/server/core/rbac/seed";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import type { AcademicActor } from "@/server/core/academics/common";
import { createSession } from "@/server/core/academics/sessions";
import { addStandardClasses, createSections, createSubjects, listClasses } from "@/server/core/academics/structure";
import { setTeacher } from "@/server/core/academics/assignments";
import { drainOutbox } from "./helpers/outbox";
import { setSetting } from "@/server/core/settings";
import { staff, students } from "@/server/core/people/schema";
import { admitStudent } from "@/server/core/people/students";
import { addStaff } from "@/server/core/people/staff";
import { signAccessToken } from "@/server/core/identity/tokens";
import "@/server/modules/handlers";
import { saveRegister } from "@/server/modules/attendance/service";
import { attendanceRecords } from "@/server/modules/attendance/schema";
import { announcementReads, announcements } from "@/server/modules/announcements/schema";
import {
  acknowledgeNotice,
  announcementDetail,
  createAnnouncement,
  inbox,
  markNoticeRead,
  publishDue,
  sentList,
  unreadNotices,
  updateAnnouncement,
  withdrawAnnouncement,
  type AnnouncementActor,
} from "@/server/modules/announcements/service";
import { requests } from "@/server/modules/requests/schema";
import { comment, decide, familyActorFor, familyList, listTypes, raiseRequest, requestDetail, saveType, schoolComment, schoolList, withdraw, type SchoolActor } from "@/server/modules/requests/service";
import { sendRequestReminders } from "@/server/modules/requests/handlers";
import { GET as reqListGET, POST as reqPOST } from "@/app/api/family/v1/students/[id]/requests/route";
import { GET as reqGET } from "@/app/api/family/v1/students/[id]/requests/[requestId]/route";
import { POST as reqCommentPOST } from "@/app/api/family/v1/students/[id]/requests/[requestId]/comments/route";
import { GET as noticesGET } from "@/app/api/family/v1/students/[id]/announcements/route";
import { POST as noticeReadPOST } from "@/app/api/family/v1/students/[id]/announcements/[announcementId]/read/route";
import { GET as tReqGET } from "@/app/api/teacher/v1/requests/route";
import { POST as tDecisionPOST } from "@/app/api/teacher/v1/requests/[id]/decision/route";
import { GET as inboxGET, POST as inboxPOST } from "@/app/api/[surface]/v1/me/notifications/route";
import { zonedMoment } from "@/lib/dates";

const S = "beef0e0e-0000-4000-8000-0000000000c6";
const OTHER = "beef0e0e-0000-4000-8000-0000000000c7";
const PREFIX = "9876537";
const m = (n: number) => `${PREFIX}${String(n).padStart(3, "0")}`;
const TZ = "Asia/Kolkata";
const TODAY = "2026-12-09";
const TOMORROW = "2026-12-10";
const NOW = new Date("2026-12-09T04:30:00Z"); // 10 am in Lucknow

let principal: AcademicActor;
let sessionId: string;
const sec: Record<string, string> = {};
const sub: Record<string, string> = {};
const kids: Record<string, string> = {};
const people: Record<string, string> = {};
const parents: Record<string, string> = {};

const run = <T,>(fn: (tx: Tx) => Promise<T>) => withTenant({ schoolId: S, userId: principal.userId }, fn);
const NAMES = { neha: "Neha Sharma", sam: "Sam Iyer", principal: "Pia Principal" } as const;
type Who = keyof typeof NAMES;
const perms = (userId: string) => withTenant({ schoolId: S, userId }, (tx) => loadPermissionSet(tx, S, userId, sessionId));
const uid = (who: Who) => (who === "principal" ? principal.userId : people[who]);
const ann = async (who: Who): Promise<AnnouncementActor> => ({
  schoolId: S,
  sessionId,
  userId: uid(who),
  name: NAMES[who],
  perms: await perms(uid(who)),
  surface: who === "principal" ? "admin" : "teacher",
});
const handler = async (who: Who): Promise<SchoolActor> => ({ schoolId: S, userId: uid(who), name: NAMES[who], perms: await perms(uid(who)), surface: who === "principal" ? "admin" : "teacher" });
const family = (mobile: number, child: string) => run((tx) => familyActorFor(tx, S, parents[m(mobile)], kids[child]));
const typeId = async (kind: string) => (await run((tx) => listTypes(tx, S))).find((t) => t.kind === kind)!.id;

const inboxOf = (type: string) => withSystem((tx) => tx.select().from(notifications).where(and(eq(notifications.schoolId, S), eq(notifications.type, type))));
const deliveries = (channel: "push" | "sms") => withSystem((tx) => tx.select().from(notificationDeliveries).where(and(eq(notificationDeliveries.schoolId, S), eq(notificationDeliveries.channel, channel))));
const resetInbox = () =>
  withSystem(async (tx) => {
    await tx.delete(notifications).where(eq(notifications.schoolId, S));
    await tx.delete(notificationDeliveries).where(eq(notificationDeliveries.schoolId, S));
  });
const audits = (action: string) => withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, S), eq(auditLogs.action, action))));

async function settle() {
  for (let i = 0; i < 100; i++) {
    await drainOutbox();
    const [{ n }] = await withSystem((tx) =>
      tx.select({ n: sql<number>`count(*)::int` }).from(outboxEvents).where(and(inArray(outboxEvents.schoolId, [S, OTHER]), eq(outboxEvents.status, "pending"))),
    );
    if (!n) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("outbox did not settle");
}

async function cleanup() {
  await withSystem(async (tx) => {
    await tx.delete(auditLogs).where(inArray(auditLogs.schoolId, [S, OTHER]));
    await tx.delete(outboxEvents).where(inArray(outboxEvents.schoolId, [S, OTHER]));
    await tx.delete(schools).where(inArray(schools.id, [S, OTHER]));
    await tx.delete(users).where(like(users.mobile, `${PREFIX}%`));
  });
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await cleanup();
  await withSystem(async (tx) => {
    await tx.insert(schools).values([
      { id: S, code: "COM-T", name: "Communication Test School", timeZone: TZ, status: "active" },
      { id: OTHER, code: "COM-O", name: "Other School", timeZone: TZ, status: "active" },
    ]);
    await tx.insert(schoolModules).values(["attendance", "calendar", "announcements", "requests"].map((moduleKey) => ({ schoolId: S, moduleKey, enabled: true })));
  });
  const [p] = await withSystem((tx) => tx.insert(users).values({ mobile: m(0), name: "Pia Principal" }).returning());
  principal = { schoolId: S, userId: p.id, name: p.name };
  await withTenant({ schoolId: S }, async (tx) => {
    const r = await seedDefaultRoles(tx, S);
    await tx.insert(staff).values({ schoolId: S, userId: p.id, employeeNo: "EMP001", designation: "Principal" });
    await tx.insert(userRoles).values({ schoolId: S, userId: p.id, roleId: r.principal });
  });
  await run(async (tx) => {
    sessionId = (await createSession(tx, principal, { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" })).id;
    await addStandardClasses(tx, principal, ["Class 7"]);
    const class7 = (await listClasses(tx, S)).find((c) => c.name === "Class 7")!.id;
    await createSections(tx, principal, sessionId, class7, ["A", "B", "C"]);
    await createSubjects(tx, principal, sessionId, class7, [
      { name: "Mathematics", color: "#2563eb" },
      { name: "English", color: "#db2777" },
    ]);
  });
  for (const r of await run((tx) => tx.execute<{ id: string; label: string }>(sql`select s.id, '7-' || s.name as label from sections s where s.school_id = ${S}`))) sec[r.label] = r.id;
  for (const r of await run((tx) => tx.execute<{ id: string; name: string }>(sql`select id, name from subjects where school_id = ${S}`))) sub[r.name] = r.id;
  await run(async (tx) => {
    const admit = async (first: string, section: string, mobiles: [string, "father" | "mother"][]) =>
      (await admitStudent(tx, principal, { firstName: first, lastName: "Test", sectionId: sec[section], admissionDate: "2026-04-01", dateOfBirth: "2014-02-11", addressLine: "4 Park Lane", city: "Lucknow", pincode: "226010", guardians: mobiles.map(([mobile, relation]) => ({ mobile, relation, name: `${first}'s ${relation}` })) }, { silent: true })).student.id;
    kids.Aarav = await admit("Aarav", "7-B", [
      [m(10), "father"],
      [m(11), "mother"],
    ]);
    // Kabir is Aarav's brother: same mother
    kids.Kabir = await admit("Kabir", "7-B", [
      [m(12), "father"],
      [m(11), "mother"],
    ]);
    kids.Riya = await admit("Riya", "7-B", [[m(13), "father"]]);
    kids.Diya = await admit("Diya", "7-A", [[m(14), "father"]]);
    for (const [k, name, mobile] of [
      ["neha", "Neha Sharma", m(1)],
      ["sam", "Sam Iyer", m(2)],
    ] as const) {
      const r = await addStaff(tx, principal, { name, mobile, designation: "Teacher" });
      people[k] = r.userId;
      people[`${k}Staff`] = r.staff.id;
    }
    // Neha: class teacher of 7-B, Maths in 7-A and 7-B. Sam: English in both. 7-A has no class teacher.
    await setTeacher(tx, principal, { sectionId: sec["7-B"], subjectId: null, staffId: people.nehaStaff });
    for (const s of ["7-A", "7-B"]) {
      await setTeacher(tx, principal, { sectionId: sec[s], subjectId: sub.Mathematics, staffId: people.nehaStaff });
      await setTeacher(tx, principal, { sectionId: sec[s], subjectId: sub.English, staffId: people.samStaff });
    }
  });
  for (const u of await withSystem((tx) => tx.select().from(users).where(like(users.mobile, `${PREFIX}%`)))) parents[u.mobile!] = u.id;
  await settle();
  await resetInbox();
});

afterAll(async () => {
  vi.useRealTimers();
  await cleanup();
  await sqlClient.end();
});

/* ------------------------------------------------------------------ notices */

describe("announcements", () => {
  it("the principal sends to the whole school: every parent once, all staff, with one push each", async () => {
    const out = await run(async (tx) => createAnnouncement(tx, await ann("principal"), { title: "Winter break", body: "School is closed from 25 December to 1 January.", audience: { kind: "school" } }, null, NOW));
    expect(out).toMatchObject({ scheduledFor: null, recipients: 7, audience: "Whole school" });
    const reads = await run((tx) => tx.select().from(announcementReads).where(eq(announcementReads.announcementId, out.id)));
    expect(reads.filter((r) => r.role === "family")).toHaveLength(5);
    expect(reads.filter((r) => r.role === "staff").map((r) => r.userId).sort()).toEqual([people.neha, people.sam].sort());
    // the mother of two gets one row about both children
    expect(reads.find((r) => r.userId === parents[m(11)])!.studentIds.sort()).toEqual([kids.Aarav, kids.Kabir].sort());
    await settle();
    const sent = await inboxOf("announcement.published");
    expect(sent.filter((n) => n.audience === "family")).toHaveLength(5);
    expect(sent.filter((n) => n.audience === "teacher")).toHaveLength(2);
    expect(sent.find((n) => n.userId === parents[m(10)])).toMatchObject({ title: "Winter break", link: `/family/notices/${out.id}`, studentId: kids.Aarav });
    expect(await deliveries("push")).toHaveLength(7);
    expect(await audits("announcements.sent")).toHaveLength(1);
    await resetInbox();
  });

  it("a teacher sends only to their own classes, and parents see who it's from", async () => {
    const neha = await ann("neha");
    const sam = await ann("sam");
    const own = await run((tx) => createAnnouncement(tx, neha, { title: "Class picnic", body: "Picnic on Friday. Bring a cap.", audience: { kind: "section", ids: [sec["7-B"]] } }, null, NOW));
    expect(own).toMatchObject({ recipients: 4, audience: "Parents of 7-B" });
    const maths = await run((tx) => createAnnouncement(tx, neha, { title: "Maths revision", body: "Revise chapters 1 to 4.", audience: { kind: "section", ids: [sec["7-A"]] } }, null, NOW));
    const english = await run((tx) => createAnnouncement(tx, sam, { title: "Reading list", body: "Two books for the holidays.", audience: { kind: "student", ids: [kids.Aarav] } }, null, NOW));
    expect(english).toMatchObject({ recipients: 2, audience: "Parents of Aarav Test" });
    const labels = await run((tx) => tx.select({ id: announcements.id, label: announcements.senderLabel }).from(announcements).where(inArray(announcements.id, [own.id, maths.id, english.id])));
    expect(Object.fromEntries(labels.map((l) => [l.id, l.label]))).toEqual({ [own.id]: "Class teacher, 7-B", [maths.id]: "Mathematics teacher", [english.id]: "English teacher" });

    await expect(run((tx) => createAnnouncement(tx, neha, { title: "Holiday", body: "No school tomorrow.", audience: { kind: "school" } }, null, NOW))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(run((tx) => createAnnouncement(tx, sam, { title: "Note", body: "A note for you.", audience: { kind: "student", ids: [kids.Diya, kids.Aarav] } }, null, NOW))).resolves.toBeTruthy();
    await expect(run((tx) => createAnnouncement(tx, neha, { title: "Empty", body: "Nobody is here.", audience: { kind: "section", ids: [sec["7-C"]] } }, null, NOW))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(run(async (tx) => createAnnouncement(tx, await ann("principal"), { title: "Empty", body: "Nobody is here.", audience: { kind: "section", ids: [sec["7-C"]] } }, null, NOW))).rejects.toThrow(/Nobody would get this yet/);
    await expect(run((tx) => createAnnouncement(tx, neha, { title: "Hi", body: "Too short title", audience: { kind: "section", ids: [sec["7-B"]] } }, null, NOW))).rejects.toThrow(/short title/);

    // a teacher's list shows their own notices only; the office sees them all
    const mine = await run((tx) => sentList(tx, S, { userId: people.neha, perms: neha.perms }));
    expect(mine.map((r) => r.title).sort()).toEqual(["Class picnic", "Maths revision"]);
    const all = await run(async (tx) => sentList(tx, S, { userId: principal.userId, perms: (await ann("principal")).perms }));
    expect(all.length).toBeGreaterThanOrEqual(5);
    await settle();
    await resetInbox();
  });

  it("a scheduled notice goes out at its time; a cancelled one never does", async () => {
    const p = await ann("principal");
    const at = zonedMoment(TOMORROW, "07:30", TZ);
    const a = await run((tx) => createAnnouncement(tx, p, { title: "Sports day kit", body: "Wear house colours tomorrow.", audience: { kind: "parents" }, scheduledFor: at.toISOString() }, null, NOW));
    expect(a.scheduledFor).toBe(at.toISOString());
    expect(a.recipients).toBe(0);
    const b = await run((tx) => createAnnouncement(tx, p, { title: "Cancelled one", body: "This should never go out.", audience: { kind: "parents" }, scheduledFor: at.toISOString() }, null, NOW));
    await run((tx) => withdrawAnnouncement(tx, p, b.id, NOW));
    expect(await run((tx) => publishDue(tx, S, NOW))).toBe(0);
    await expect(run((tx) => createAnnouncement(tx, p, { title: "Too far", body: "Far in the future.", audience: { kind: "parents" }, scheduledFor: new Date(NOW.getTime() + 90 * 86400_000).toISOString() }, null, NOW))).rejects.toThrow(/at most 60 days/);

    expect(await run((tx) => publishDue(tx, S, new Date(at.getTime() + 60_000)))).toBe(1);
    const [row] = await run((tx) => tx.select().from(announcements).where(eq(announcements.id, a.id)));
    expect(row.recipients).toBe(5);
    const [cancelled] = await run((tx) => tx.select().from(announcements).where(eq(announcements.id, b.id)));
    expect(cancelled.publishedAt).toBeNull();
    expect(await audits("announcements.cancelled")).toHaveLength(1);
    await settle();
    expect((await inboxOf("announcement.published")).filter((n) => n.title === "Sports day kit")).toHaveLength(5);
    await resetInbox();
  });

  it("parents read and acknowledge; the sender sees counts and who hasn't acknowledged", async () => {
    const neha = await ann("neha");
    const a = await run((tx) => createAnnouncement(tx, neha, { title: "Consent form", body: "Please acknowledge the trip consent.", audience: { kind: "section", ids: [sec["7-B"]] }, needsAck: true }, null, NOW));
    let d = await run((tx) => announcementDetail(tx, S, a.id, { userId: people.neha, perms: neha.perms }));
    expect(d.counts.family).toEqual({ total: 4, read: 0, acked: 0 });
    expect(d.pending.map((x) => x.name)).toEqual(["Aarav Test", "Kabir Test", "Riya Test"]);

    await run((tx) => acknowledgeNotice(tx, S, parents[m(10)], a.id, NOW));
    d = await run((tx) => announcementDetail(tx, S, a.id, { userId: people.neha, perms: neha.perms }));
    expect(d.counts.family).toEqual({ total: 4, read: 1, acked: 1 });
    expect(d.pending.map((x) => x.name)).toEqual(["Kabir Test", "Riya Test"]);

    // the mother of both sees it under either child
    for (const child of ["Aarav", "Kabir"]) {
      const list = await run((tx) => inbox(tx, S, { userId: parents[m(11)], role: "family", studentId: kids[child] }));
      expect(list.find((n) => n.id === a.id)).toMatchObject({ needsAck: true, read: false, senderName: "Neha Sharma", senderLabel: "Class teacher, 7-B" });
    }
    const who = { userId: parents[m(13)], role: "family" as const, studentId: kids.Riya };
    const before = await run((tx) => unreadNotices(tx, S, who));
    await run((tx) => markNoticeRead(tx, S, parents[m(13)], "family", a.id, NOW));
    expect(await run((tx) => unreadNotices(tx, S, who))).toBe(before - 1);

    const plain = await run((tx) => createAnnouncement(tx, neha, { title: "Plain note", body: "Nothing to acknowledge.", audience: { kind: "section", ids: [sec["7-B"]] } }, null, NOW));
    await expect(run((tx) => acknowledgeNotice(tx, S, parents[m(10)], plain.id, NOW))).rejects.toThrow(/doesn't ask for an acknowledgement/);
    // Sam can't open Neha's notice details
    await expect(run(async (tx) => announcementDetail(tx, S, a.id, { userId: people.sam, perms: (await ann("sam")).perms }))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await settle();
    await resetInbox();
  });

  it("only the sender or the office can edit or withdraw; withdrawn notices leave parents' lists", async () => {
    const neha = await ann("neha");
    const a = await run((tx) => createAnnouncement(tx, neha, { title: "Library day", body: "Return library books.", audience: { kind: "section", ids: [sec["7-B"]] } }, null, NOW));
    await expect(run(async (tx) => withdrawAnnouncement(tx, await ann("sam"), a.id, NOW))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await run((tx) => updateAnnouncement(tx, neha, a.id, { title: "Library day (Thursday)", body: "Return library books on Thursday.", audience: { kind: "school" } }, null, NOW));
    const [row] = await run((tx) => tx.select().from(announcements).where(eq(announcements.id, a.id)));
    expect(row).toMatchObject({ title: "Library day (Thursday)", recipients: 4 });
    expect(row.editedAt).not.toBeNull();
    const seen = () => run((tx) => inbox(tx, S, { userId: parents[m(10)], role: "family", studentId: kids.Aarav }));
    expect((await seen()).some((n) => n.id === a.id)).toBe(true);
    await run(async (tx) => withdrawAnnouncement(tx, await ann("principal"), a.id, NOW));
    expect((await seen()).some((n) => n.id === a.id)).toBe(false);
    expect(await audits("announcements.withdrawn")).toHaveLength(1);
    await settle();
    await resetInbox();
  });

  it("urgent notices also go by SMS when allowed, even past a mute; each parent gets their language", async () => {
    await run((tx) => setSetting(tx, S, "announcements.smsForUrgent", true));
    await withSystem((tx) => savePreferences(tx, parents[m(13)], { muted: ["notices"] }));
    await withSystem((tx) => savePreferences(tx, parents[m(12)], { language: "hi" }));
    const neha = await ann("neha");
    await run((tx) => createAnnouncement(tx, neha, { title: "Uniform check", body: "Full uniform on Monday.", audience: { kind: "section", ids: [sec["7-B"]] } }, null, NOW));
    await settle();
    // muted: still in the inbox, but no push
    expect((await inboxOf("announcement.published")).map((n) => n.userId)).toContain(parents[m(13)]);
    expect((await deliveries("push")).map((d) => d.userId)).not.toContain(parents[m(13)]);
    expect(await deliveries("sms")).toHaveLength(0);
    await resetInbox();

    await run((tx) => createAnnouncement(tx, neha, { title: "School closed today", body: "Heavy rain: school is closed today.", audience: { kind: "section", ids: [sec["7-B"]] }, urgent: true }, null, NOW));
    await settle();
    expect((await deliveries("sms")).map((d) => d.to).sort()).toEqual([m(10), m(11), m(12), m(13)]);
    expect((await deliveries("push")).map((d) => d.userId)).toContain(parents[m(13)]);
    const alerts = await inboxOf("announcement.published");
    expect(alerts.find((n) => n.userId === parents[m(12)])!.title).toBe("ज़रूरी सूचना: School closed today");
    expect(alerts.find((n) => n.userId === parents[m(10)])).toMatchObject({ title: "Urgent: School closed today", tone: "danger" });
    await withSystem((tx) => savePreferences(tx, parents[m(13)], { muted: [] }));
    await withSystem((tx) => savePreferences(tx, parents[m(12)], { language: "en" }));
    await resetInbox();
  });
});

/* ----------------------------------------------------------------- requests */

describe("parent requests", () => {
  it("every school starts with the doc's five request types, routed as it says", async () => {
    const types = await run((tx) => listTypes(tx, S));
    expect(types.map((t) => [t.kind, t.route])).toEqual([
      ["leave", "class_teacher"],
      ["profile_correction", "office"],
      ["certificate", "office"],
      ["meeting", "class_teacher"],
      ["query", "class_teacher"],
    ]);
  });

  it("one day, end to end (steps 3–4): a leave for today and tomorrow, approved by the class teacher", async () => {
    const neha = await handler("neha");
    // step 1: Aarav is marked absent this morning
    await run((tx) => saveRegister(tx, { ...neha, timeZone: TZ, surface: "teacher" }, { sectionId: sec["7-B"], date: TODAY, entries: [kids.Aarav, kids.Kabir, kids.Riya].map((id) => ({ studentId: id, status: id === kids.Aarav ? ("absent" as const) : ("present" as const) })) }));
    await settle();
    await resetInbox();

    // step 3: his father applies for leave for today and tomorrow
    const dad = await family(10, "Aarav");
    const r = await run(async (tx) => raiseRequest(tx, dad, { typeId: await typeId("leave"), fromDate: TODAY, toDate: TOMORROW, reason: "Fever" }, null, TODAY));
    expect(r).toMatchObject({ route: "class_teacher", summary: "9–10 Dec (2 days) · Fever" });
    await settle();
    const told = await inboxOf("request.handler");
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ userId: people.neha, audience: "teacher", title: "New leave application: Aarav Test (7-B)", link: `/teacher/requests/${r.id}` });

    // only the class teacher (or the office) can act on it
    const sam = await handler("sam");
    expect((await run((tx) => schoolList(tx, S, sam.perms))).some((x) => x.id === r.id)).toBe(false);
    await expect(run((tx) => requestDetail(tx, S, r.id, { kind: "school", perms: sam.perms }))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(run((tx) => decide(tx, sam, r.id, { decision: "approve" }, TODAY))).rejects.toMatchObject({ code: "FORBIDDEN" });
    const view = await run((tx) => requestDetail(tx, S, r.id, { kind: "school", perms: neha.perms }));
    expect(view).toMatchObject({ status: "submitted", relation: "Father", raisedBy: "Aarav's father", handledBy: "Class teacher (Neha Sharma)", can: { review: true, decide: ["approve", "reject"], reply: true, withdraw: false } });

    // step 4: Neha approves; LeaveApproved turns today's Absent into Leave and pre-fills tomorrow
    await run((tx) => decide(tx, neha, r.id, { decision: "approve", note: "Get well soon." }, TODAY));
    await settle();
    const marks = await run((tx) => tx.select().from(attendanceRecords).where(eq(attendanceRecords.studentId, kids.Aarav)));
    expect(Object.fromEntries(marks.map((x) => [x.date, x.status]))).toEqual({ [TODAY]: "leave", [TOMORROW]: "leave" });
    const parentsTold = await inboxOf("request.status");
    expect(parentsTold.map((n) => n.userId).sort()).toEqual([parents[m(10)], parents[m(11)]].sort());
    expect(parentsTold[0]).toMatchObject({ title: "Approved: Aarav's leave request", tone: "success", studentId: kids.Aarav, link: `/family/requests/${r.id}` });
    expect(parentsTold[0].body).toMatch(/Attendance will show Leave for those days\. Get well soon\./);
    const after = await run((tx) => requestDetail(tx, S, r.id, { kind: "family", studentId: kids.Aarav }));
    expect(after.thread.map((t) => [t.kind, t.status, t.body])).toEqual([["status", "approved", "Get well soon."]]);
    expect(after.can).toEqual({ review: false, decide: [], reply: false, withdraw: false });
    await expect(run((tx) => decide(tx, neha, r.id, { decision: "reject", note: "Changed my mind" }, TODAY))).rejects.toMatchObject({ code: "REQUEST_CLOSED" });
    expect(await audits("requests.approved")).toHaveLength(1);
    await resetInbox();
  });

  it("leave checks: dates, length, reason and overlapping applications", async () => {
    const mum = await family(11, "Kabir");
    const leave = await typeId("leave");
    const raise = (input: Record<string, unknown>) => run((tx) => raiseRequest(tx, mum, { typeId: leave, ...input }, null, TODAY));
    await expect(raise({ fromDate: TOMORROW, toDate: TODAY, reason: "Trip" })).rejects.toThrow(/last day can't be before the first/);
    await expect(raise({ fromDate: "2026-11-20", reason: "Late" })).rejects.toThrow(/up to 7 days after/);
    await expect(raise({ fromDate: "2026-12-14", toDate: "2027-01-20", reason: "Travel" })).rejects.toThrow(/at most 31 days/);
    await expect(raise({ fromDate: TOMORROW })).rejects.toThrow(/Say why/);
    await raise({ fromDate: "2026-12-14", toDate: "2026-12-16", reason: "Family wedding" });
    await expect(raise({ fromDate: "2026-12-16", toDate: "2026-12-18", reason: "Again" })).rejects.toThrow(/already a leave application for 14–16 Dec/);
    await settle();
    await resetInbox();
  });

  it("a profile correction goes to the office; approving it updates the profile, audited", async () => {
    const mum = await family(11, "Kabir");
    const correction = await typeId("profile_correction");
    const raise = (changes: { field: string; to: string }[]) => run((tx) => raiseRequest(tx, mum, { typeId: correction, changes, reason: "Typo in the register" }, null, TODAY));
    await expect(raise([{ field: "dateOfBirth", to: "2014-02-11" }])).rejects.toThrow(/already says/);
    await expect(raise([{ field: "pincode", to: "2260" }])).rejects.toThrow(/PIN code/);
    await expect(raise([{ field: "admissionNo", to: "X1" }])).rejects.toThrow(/can't be corrected from the app/);
    await expect(raise([{ field: "dateOfBirth", to: "2030-01-01" }])).rejects.toThrow(/must be in the past/);
    const r = await raise([
      { field: "dateOfBirth", to: "2014-05-03" },
      { field: "addressLine", to: "12 MG road" },
    ]);
    expect(r).toMatchObject({ route: "office", summary: "Date of birth, address" });
    await settle();
    expect((await inboxOf("request.handler")).map((n) => [n.userId, n.audience, n.link])).toEqual([[principal.userId, "admin", `/admin/requests/${r.id}`]]);

    const neha = await handler("neha");
    await expect(run((tx) => decide(tx, neha, r.id, { decision: "approve" }, TODAY))).rejects.toMatchObject({ code: "FORBIDDEN" });
    const office = await handler("principal");
    const view = await run((tx) => requestDetail(tx, S, r.id, { kind: "school", perms: office.perms }));
    expect(view.details.changes).toEqual([
      { field: "dateOfBirth", from: "11 Feb 2014", to: "2014-05-03" },
      { field: "addressLine", from: "4 Park Lane", to: "12 MG road" },
    ]);
    // the office tidies the address before approving
    await run((tx) => decide(tx, office, r.id, { decision: "approve", changes: [{ field: "dateOfBirth", to: "2014-05-03" }, { field: "addressLine", to: "12, MG Road" }] }, TODAY));
    await settle();
    const [kabir] = await run((tx) => tx.select().from(students).where(eq(students.id, kids.Kabir)));
    expect(kabir).toMatchObject({ dateOfBirth: "2014-05-03", addressLine: "12, MG Road", city: "Lucknow" });
    const [log] = await audits("student.updated");
    expect(log).toMatchObject({ actorId: principal.userId, actorName: "Pia Principal" });
    expect(log.after).toEqual({ dateOfBirth: "2014-05-03", addressLine: "12, MG Road" });
    expect((await inboxOf("request.status")).map((n) => n.title)).toEqual(["Approved: Kabir's profile correction request", "Approved: Kabir's profile correction request"]);
    await resetInbox();
  });

  it("replies move a new request to In review; queries are resolved, rejections need a reason, parents can withdraw", async () => {
    const dad = await family(13, "Riya");
    const neha = await handler("neha");
    const office = await handler("principal");
    const q = await run(async (tx) => raiseRequest(tx, dad, { typeId: await typeId("query"), message: "When is the next PTM?" }, null, TODAY));
    await run((tx) => schoolComment(tx, neha, q.id, "I'll check and tell you today."));
    const d = await run((tx) => requestDetail(tx, S, q.id, { kind: "family", studentId: kids.Riya }));
    expect(d.status).toBe("in_review");
    expect(d.thread.map((t) => [t.side, t.kind, t.status ?? t.body])).toEqual([
      ["school", "comment", "I'll check and tell you today."],
      ["school", "status", "in_review"],
    ]);
    await run((tx) => comment(tx, dad, "family", q.id, "Thank you"));
    await settle();
    expect((await inboxOf("request.status")).find((n) => n.userId === parents[m(13)])!.body).toBe("Neha Sharma: I'll check and tell you today.");
    expect((await inboxOf("request.handler")).map((n) => n.title)).toContain("Reply on general query: Riya Test (7-B)");
    await expect(run((tx) => decide(tx, neha, q.id, { decision: "approve" }, TODAY))).rejects.toThrow(/can't be approved/);
    await expect(run((tx) => decide(tx, neha, q.id, { decision: "resolve" }, TODAY))).rejects.toThrow(/Write your answer/);
    await run((tx) => decide(tx, neha, q.id, { decision: "resolve", note: "PTM is on 19 December." }, TODAY));

    const cert = await run(async (tx) => raiseRequest(tx, dad, { typeId: await typeId("certificate"), certificate: "bonafide", purpose: "Passport application" }, null, TODAY));
    expect(cert).toMatchObject({ route: "office", summary: "Bonafide certificate · Passport application" });
    await expect(run((tx) => decide(tx, office, cert.id, { decision: "reject" }, TODAY))).rejects.toThrow(/Tell the parent why/);
    await run((tx) => decide(tx, office, cert.id, { decision: "reject", note: "Please collect the form from the office first." }, TODAY));

    const meet = await run(async (tx) => raiseRequest(tx, dad, { typeId: await typeId("meeting"), topic: "Maths progress", fromDate: "2026-12-12", preferredTime: "After school" }, null, TODAY));
    expect(meet.summary).toBe("Maths progress · 12 Dec, after school");
    await run((tx) => withdraw(tx, dad, meet.id, kids.Riya));
    await expect(run((tx) => decide(tx, neha, meet.id, { decision: "approve" }, TODAY))).rejects.toMatchObject({ code: "REQUEST_CLOSED" });
    await expect(run((tx) => withdraw(tx, dad, cert.id, kids.Riya))).rejects.toMatchObject({ code: "REQUEST_CLOSED" });
    // another family can't see or withdraw it
    await expect(run((tx) => requestDetail(tx, S, cert.id, { kind: "family", studentId: kids.Aarav }))).rejects.toMatchObject({ code: "NOT_FOUND" });

    const list = await run((tx) => familyList(tx, S, kids.Riya));
    expect(list.map((x) => [x.kind, x.status])).toEqual([
      ["meeting", "withdrawn"],
      ["certificate", "rejected"],
      ["query", "resolved"],
    ]);
    await settle();
    await resetInbox();
  });

  it("a class without a class teacher sends everything to the office", async () => {
    const dad = await family(14, "Diya");
    const r = await run(async (tx) => raiseRequest(tx, dad, { typeId: await typeId("leave"), fromDate: TOMORROW, reason: "Doctor's appointment" }, null, TODAY));
    expect(r.route).toBe("office");
    await settle();
    expect((await inboxOf("request.handler")).map((n) => n.userId)).toEqual([principal.userId]);
    await resetInbox();
  });

  it("handlers are reminded once when a request waits longer than the school's limit", async () => {
    await run((tx) => setSetting(tx, S, "requests.reminderAfterHours", 24));
    const dad = await family(10, "Aarav");
    const r = await run(async (tx) => raiseRequest(tx, dad, { typeId: await typeId("query"), message: "Is there school on Saturday?" }, null, TODAY));
    await settle();
    await resetInbox();
    // the wait counts from the request's own clock (the database's), not the test's fixed NOW
    const [{ at }] = await run((tx) => tx.select({ at: requests.lastActivityAt }).from(requests).where(eq(requests.id, r.id)));
    expect(await sendRequestReminders(new Date(at.getTime() + 2 * 3600_000), [S])).toBe(0);
    const later = new Date(at.getTime() + 30 * 3600_000);
    expect(await sendRequestReminders(later, [S])).toBeGreaterThanOrEqual(1);
    const reminders = await inboxOf("request.reminder");
    const mine = reminders.filter((n) => (n.data as { requestId: string }).requestId === r.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ userId: people.neha, title: "Still waiting: query request for Aarav Test (7-B)" });
    await sendRequestReminders(new Date(later.getTime() + 3600_000), [S]);
    expect((await inboxOf("request.reminder")).filter((n) => (n.data as { requestId: string }).requestId === r.id)).toHaveLength(1);
    await resetInbox();
  });

  it("the office renames, re-routes and switches off types; parents only see the ones that are on", async () => {
    const office = await handler("principal");
    const neha = await handler("neha");
    const cert = await typeId("certificate");
    await expect(run((tx) => saveType(tx, neha, cert, { name: "Certificates", route: "office", active: false }))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await run((tx) => saveType(tx, office, cert, { name: "Certificates", route: "office", active: false }));
    expect((await run((tx) => listTypes(tx, S, { activeOnly: true }))).map((t) => t.kind)).not.toContain("certificate");
    const dad = await family(10, "Aarav");
    await expect(run((tx) => raiseRequest(tx, dad, { typeId: cert, certificate: "tc", purpose: "Moving city" }, null, TODAY))).rejects.toThrow(/isn't available/);
    const added = await run((tx) => saveType(tx, office, null, { name: "Transport query", description: "Bus routes and timings.", route: "office", active: true }));
    const t = (await run((tx) => listTypes(tx, S))).find((x) => x.id === added.id)!;
    expect(t).toMatchObject({ kind: "query", route: "office" });
    await expect(run((tx) => saveType(tx, office, null, { name: "transport QUERY", route: "office", active: true }))).rejects.toThrow(/already a type/);
    await run((tx) => saveType(tx, office, cert, { name: "Certificate", route: "office", active: true }));
  });
});

/* -------------------------------------------------------------- settings */

describe("notification settings", () => {
  it("map each alert to a switch; muting is saved per person", async () => {
    expect([categoryOf("attendance.absent"), categoryOf("diary.digest"), categoryOf("results.exam"), categoryOf("announcement.published"), categoryOf("request.status"), categoryOf("exams.datesheet"), categoryOf("welcome")]).toEqual([
      "attendance",
      "diary",
      "results",
      "notices",
      "requests",
      "calendar",
      null,
    ]);
    const saved = await withSystem((tx) => savePreferences(tx, parents[m(14)], { language: "hi", muted: ["diary", "diary", "results"] }));
    expect(saved).toEqual({ language: "hi", muted: ["diary", "results"] });
    expect(await withSystem((tx) => getPreferences(tx, parents[m(14)]))).toEqual(saved);
    await withSystem((tx) => savePreferences(tx, parents[m(14)], { language: "en", muted: [] }));
  });
});

/* ------------------------------------------------------------------ REST */

describe("REST for the apps", () => {
  type Handler = (req: NextRequest, route: { params: Promise<Record<string, string>> }) => Promise<Response>;
  const call = async (h: Handler, url: string, params: Record<string, string>, init: { token?: string; method?: string; body?: unknown; key?: string } = {}) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (init.token) headers.authorization = `Bearer ${init.token}`;
    if (init.key) headers["idempotency-key"] = init.key;
    const res = await h(new NextRequest(`http://localhost${url}`, { method: init.method ?? "GET", headers, body: init.body ? JSON.stringify(init.body) : undefined }), { params: Promise.resolve(params) });
    const json = await res.json();
    observe(init.method ?? "GET", url, res.status, json, res.headers.get("content-type"));
    return { status: res.status, json };
  };
  const parent = (mobile: number, children: string[]) => signAccessToken({ sub: parents[m(mobile)], srf: "family", cid: "test-app", did: "test-device", stu: children.map((c) => kids[c]) });
  const teacher = (who: "neha" | "sam") => signAccessToken({ sub: people[who], srf: "teacher", cid: "test-app", did: "test-device", sch: S });

  it("a parent raises a leave from the app (retries are safe), follows it and replies", async () => {
    const token = await parent(13, ["Riya"]);
    const base = `/api/family/v1/students/${kids.Riya}/requests`;
    const list = await call(reqListGET, base, { id: kids.Riya }, { token });
    expect(list.status).toBe(200);
    const leave = list.json.types.find((t: { kind: string }) => t.kind === "leave");
    const body = { typeId: leave.id, fromDate: "2026-12-21", toDate: "2026-12-22", reason: "Out of town" };
    const first = await call(reqPOST, base, { id: kids.Riya }, { token, method: "POST", body, key: "leave-riya-0001" });
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ route: "class_teacher", summary: "21–22 Dec (2 days) · Out of town" });
    const again = await call(reqPOST, base, { id: kids.Riya }, { token, method: "POST", body, key: "leave-riya-0001" });
    expect(again.json.id).toBe(first.json.id);
    expect((await run((tx) => tx.select().from(requests).where(and(eq(requests.studentId, kids.Riya), eq(requests.kind, "leave"))))).length).toBe(1);
    // not their child
    expect((await call(reqPOST, `/api/family/v1/students/${kids.Aarav}/requests`, { id: kids.Aarav }, { token, method: "POST", body })).status).toBe(403);

    const one = await call(reqGET, `${base}/${first.json.id}`, { id: kids.Riya, requestId: first.json.id }, { token });
    expect(one.json).toMatchObject({ status: "submitted", handledBy: "Class teacher (Neha Sharma)", raisedMobile: null, can: { withdraw: true, reply: true } });
    const reply = await call(reqCommentPOST, `${base}/${first.json.id}/comments`, { id: kids.Riya, requestId: first.json.id }, { token, method: "POST", body: { body: "We return on the 23rd." } });
    expect(reply.json).toEqual({ status: "submitted" });

    // the class teacher's app lists it and approves it, once
    const t = await teacher("neha");
    const open = await call(tReqGET, "/api/teacher/v1/requests", {}, { token: t });
    expect(open.json.requests.map((r: { id: string }) => r.id)).toContain(first.json.id);
    expect((await call(tReqGET, "/api/teacher/v1/requests", {}, { token: await teacher("sam") })).json.requests).toEqual([]);
    const url = `/api/teacher/v1/requests/${first.json.id}/decision`;
    expect((await call(tDecisionPOST, url, { id: first.json.id }, { token: await teacher("sam"), method: "POST", body: { decision: "approve" } })).status).toBe(403);
    const ok = await call(tDecisionPOST, url, { id: first.json.id }, { token: t, method: "POST", body: { decision: "approve" }, key: "decide-riya-0001" });
    expect(ok).toEqual({ status: 200, json: { status: "approved" } });
    expect((await call(tDecisionPOST, url, { id: first.json.id }, { token: t, method: "POST", body: { decision: "approve" }, key: "decide-riya-0001" })).json).toEqual({ status: "approved" });
    expect((await call(tDecisionPOST, url, { id: first.json.id }, { token: t, method: "POST", body: { decision: "approve" } })).status).toBe(409);
    await settle();
  });

  it("a parent reads and acknowledges notices; the inbox counts unread and marks all read", async () => {
    const neha = await ann("neha");
    const a = await run((tx) => createAnnouncement(tx, neha, { title: "Annual day rehearsal", body: "Rehearsal on Saturday at 9 am.", audience: { kind: "section", ids: [sec["7-B"]] }, needsAck: true }, null, NOW));
    await settle();
    const token = await parent(12, ["Kabir"]);
    const notices = await call(noticesGET, `/api/family/v1/students/${kids.Kabir}/announcements`, { id: kids.Kabir }, { token });
    expect(notices.json.notices.find((n: { id: string }) => n.id === a.id)).toMatchObject({ title: "Annual day rehearsal", needsAck: true, read: false, acknowledgedAt: null });
    const unread = notices.json.unread;
    const ack = await call(noticeReadPOST, `/api/family/v1/students/${kids.Kabir}/announcements/${a.id}/read`, { id: kids.Kabir, announcementId: a.id }, { token, method: "POST", body: { acknowledge: true } });
    expect(ack.status).toBe(200);
    expect((await call(noticesGET, `/api/family/v1/students/${kids.Kabir}/announcements`, { id: kids.Kabir }, { token })).json.unread).toBe(unread - 1);
    // a notice for another class isn't theirs
    const other = await run((tx) => createAnnouncement(tx, neha, { title: "7-A only", body: "Only for 7-A parents.", audience: { kind: "section", ids: [sec["7-A"]] } }, null, NOW));
    expect((await call(noticeReadPOST, `/api/family/v1/students/${kids.Kabir}/announcements/${other.id}/read`, { id: kids.Kabir, announcementId: other.id }, { token, method: "POST", body: {} })).status).toBe(404);

    const inboxUrl = "/api/family/v1/me/notifications";
    const box = await call(inboxGET, inboxUrl, { surface: "family" }, { token });
    expect(box.status).toBe(200);
    expect(box.json.unread).toBeGreaterThan(0);
    expect(box.json.items.find((n: { link: string }) => n.link === `/family/notices/${a.id}`)).toMatchObject({ type: "announcement.published", studentId: kids.Kabir, read: false });
    expect((await call(inboxPOST, inboxUrl, { surface: "family" }, { token, method: "POST", body: { read: "all" } })).status).toBe(200);
    expect((await call(inboxGET, inboxUrl, { surface: "family" }, { token })).json.unread).toBe(0);
    expect((await call(inboxGET, inboxUrl, { surface: "family" })).status).toBe(401);
    expect((await call(inboxGET, "/api/platform/v1/me/notifications", { surface: "platform" }, { token })).status).toBe(404);
  });
});

describe("tenancy", () => {
  it("requests and notices stay inside the school", async () => {
    const seen = await withTenant({ schoolId: OTHER }, async (tx) => ({
      requests: (await tx.select().from(requests)).length,
      notices: (await tx.select().from(announcements)).length,
      reads: (await tx.select().from(announcementReads)).length,
    }));
    expect(seen).toEqual({ requests: 0, notices: 0, reads: 0 });
  });
});
