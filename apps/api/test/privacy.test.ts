import type { INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import request from "supertest";
import { PRIVACY_VERSION, todayIn } from "@erp/contracts";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { REDIS } from "../src/common/redis.module";
import { type DeliverJob, NotifyService } from "../src/notify/notify.service";
import { ConsoleSmsSender, SMS_SENDER } from "../src/notify/sms";
import { PrivacyService } from "../src/privacy/privacy.service";
import { startApp } from "./app";
import { PASSWORD, client, signIn, world, type World } from "./world";

let app: INestApplication;
let w: World;
let api: ReturnType<typeof client>;
let admin: string;
let teacher: string;
let parent: string;
let student: string;
let otherParent: string;
let aarav = "";
let riya = "";
let riyaAdmission = "";
let riyaParentId = "";
let copyId = "";
const riyaPhone = `+9168${String(Date.now() % 100_000_000).padStart(8, "0")}`;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const pathOf = (url: string) => new URL(url).pathname + new URL(url).search;
const inbox = (userId: string) =>
  w.db.school(w.A.id, (tx) => tx.notification.findMany({ where: { schoolId: w.A.id, userId }, orderBy: { createdAt: "desc" } }));

async function otp(phone: string) {
  const sms = app.get<ConsoleSmsSender>(SMS_SENDER);
  await app.get<Redis>(REDIS).del(`erp:auth:otp:cool:${phone}`, `erp:auth:otp:hour:${phone}`);
  await api.post("/api/v2/auth/otp/request").send({ phone });
  const code = /(\d{6})/.exec(sms.lastTo(phone)!.text)![1];
  const r = await api.post("/api/v2/auth/otp/verify").send({ phone, code, client: "app", school: w.A.code });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.tokens.accessToken as string;
}

beforeAll(async () => {
  app = await startApp();
  w = await world();
  api = client(app);
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
  vi.spyOn(app.get(NotifyService), "queue").mockImplementation((_job: DeliverJob) => Promise.resolve());

  await api
    .post("/api/v2/academics/quick-setup")
    .set(auth(admin))
    .send({ classes: ["Class 6"], sections: ["A"], subjects: ["English"] });
  const s = await api.get("/api/v2/academics/structure").set(auth(admin));
  const sectionId = s.body.classes[0].sections[0].id;
  const admit = async (name: string, guardian: { name: string; phone: string; relation: string }, extra: object = {}) => {
    const r = await api
      .post("/api/v2/students")
      .set(auth(admin))
      .send({ name, sectionId, dateOfBirth: "2014-05-02", address: "12 Lake Road", guardians: [guardian], ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body;
  };
  const a = await admit(
    "Aarav Gupta",
    { name: "Parent of two", phone: w.people.parent.phone!.replace("+91", ""), relation: "father" },
    { admissionNo: w.admissionNo },
  );
  aarav = a.id;
  const r = await admit("Riya Das", { name: "Mother of Riya", phone: riyaPhone.replace("+91", ""), relation: "mother" });
  riya = r.id;
  riyaAdmission = r.admissionNo;
  riyaParentId = (await w.db.platform((tx) => tx.user.findUniqueOrThrow({ where: { phone: riyaPhone } }))).id;

  parent = await otp(w.people.parent.phone!);
  otherParent = await otp(riyaPhone);
  student = (await api.post("/api/v2/auth/student").send({ school: w.A.code, admissionNo: w.admissionNo, password: PASSWORD, client: "app" })).body.tokens
    ?.accessToken;
});

afterAll(async () => {
  await w?.db.platform((tx) => tx.user.deleteMany({ where: { id: riyaParentId } }));
  await w?.cleanup();
  await app?.close();
});

describe("the privacy notice", () => {
  it("is asked of parents once per version, and not of staff", async () => {
    expect((await api.get("/api/v2/auth/me").set(auth(parent))).body.privacyNeeded).toBe(true);
    expect((await api.get("/api/v2/auth/me").set(auth(teacher))).body.privacyNeeded).toBe(false);
    const v = await api.get("/api/v2/my/privacy").set(auth(parent));
    expect(v.body).toMatchObject({ version: PRIVACY_VERSION, schoolName: "Test School A", contact: null, acceptedAt: null, needed: true });

    const old = await api.post("/api/v2/my/privacy/accept").set(auth(parent)).send({ version: "2020-01" });
    expect(old.status).toBe(409);
    expect(old.body.error.code).toBe("NOTICE_CHANGED");
    const ok = await api.post("/api/v2/my/privacy/accept").set(auth(parent)).set("user-agent", "Mozilla/5.0 (iPhone)").send({ version: PRIVACY_VERSION });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.needed).toBe(false);
    expect(ok.body.acceptedAt).toBeTruthy();
    // accepting again keeps the first time
    const again = await api.post("/api/v2/my/privacy/accept").set(auth(parent)).send({ version: PRIVACY_VERSION });
    expect(again.body.acceptedAt).toBe(ok.body.acceptedAt);
    expect((await api.get("/api/v2/auth/me").set(auth(parent))).body.privacyNeeded).toBe(false);

    const row = await w.db.school(w.A.id, (tx) => tx.privacyConsent.findFirstOrThrow({ where: { schoolId: w.A.id, userId: w.people.parent.id } }));
    expect(row).toMatchObject({ version: PRIVACY_VERSION, device: "iPhone" });
    // the same person in School B hasn't accepted B's notice
    const inB = await w.db.school(w.B.id, (tx) => tx.privacyConsent.count({ where: { schoolId: w.B.id } }));
    expect(inB).toBe(0);
  });

  it("names the school's contact, set by someone who handles privacy", async () => {
    expect((await api.put("/api/v2/privacy/contact").set(auth(teacher)).send({ contact: null })).status).toBe(403);
    expect(
      (
        await api
          .put("/api/v2/privacy/contact")
          .set(auth(admin))
          .send({ contact: { name: "M" } })
      ).status,
    ).toBe(422);
    const r = await api
      .put("/api/v2/privacy/contact")
      .set(auth(admin))
      .send({ contact: { name: "Mrs. Rao, the office", phone: "98290 12345", email: "office@school.test" } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({
      version: PRIVACY_VERSION,
      contact: { name: "Mrs. Rao, the office", phone: "+919829012345", email: "office@school.test" },
      accepted: 1,
    });
    expect(r.body.parents).toBeGreaterThanOrEqual(2);
    expect((await api.get("/api/v2/my/privacy").set(auth(otherParent))).body.contact.name).toBe("Mrs. Rao, the office");
    const log = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirstOrThrow({ where: { schoolId: w.A.id, action: "privacy.contact" } }));
    expect(log.after).toMatchObject({ name: "Mrs. Rao, the office" });
  });
});

describe("who opened a child's record", () => {
  it("logs staff opening the profile and fees, once per few minutes, and not families", async () => {
    expect((await api.get(`/api/v2/students/${aarav}`).set(auth(admin))).status).toBe(200);
    expect((await api.get(`/api/v2/students/${aarav}`).set(auth(admin))).status).toBe(200);
    expect((await api.get(`/api/v2/fees/students/${aarav}`).set(auth(admin))).status).toBe(200);
    await api.get("/api/v2/my/fees").set(auth(parent));
    await api.get(`/api/v2/students/${riya}`).set(auth(admin));

    const log = await api.get(`/api/v2/privacy/access-log?studentId=${aarav}`).set(auth(admin));
    expect(log.status, JSON.stringify(log.body)).toBe(200);
    expect(log.body.items.map((i: { area: string }) => i.area).sort()).toEqual(["fees", "profile"]);
    expect(log.body.items[0]).toMatchObject({ actorName: "Admin A", roleName: "School admin", student: { id: aarav, name: "Aarav Gupta" } });
    const all = await api.get("/api/v2/privacy/access-log?limit=2").set(auth(admin));
    expect(all.body.items).toHaveLength(2);
    expect(all.body.nextCursor).toBeTruthy();
    const next = await api.get(`/api/v2/privacy/access-log?limit=2&cursor=${all.body.nextCursor}`).set(auth(admin));
    expect(next.body.items).toHaveLength(1);
    const byArea = await api.get(`/api/v2/privacy/access-log?area=fees&userId=${w.people.adminA.id}`).set(auth(admin));
    expect(byArea.body.items).toHaveLength(1);
    expect((await api.get("/api/v2/privacy/access-log").set(auth(teacher))).status).toBe(403);
  });
});

describe("families' requests", () => {
  it("are a parent's: a student is told to ask a parent, staff and other families get 404", async () => {
    const ask = (t: string, body: object) => api.post("/api/v2/my/data-requests").set(auth(t)).send(body);
    expect((await ask(student, { studentId: aarav, kind: "copy" })).status).toBe(403);
    expect((await ask(teacher, { studentId: aarav, kind: "copy" })).status).toBe(404);
    expect((await ask(otherParent, { studentId: aarav, kind: "copy" })).status).toBe(404);
    const vague = await ask(parent, { studentId: aarav, kind: "correct" });
    expect(vague.status).toBe(422);

    const r = await ask(parent, { studentId: aarav, kind: "copy" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ kind: "copy", status: "open", student: { name: "Aarav Gupta" }, requestedBy: { name: "Parent of two" }, copyReady: false });
    copyId = r.body.id;
    expect((await ask(parent, { studentId: aarav, kind: "copy" })).body.error.code).toBe("ALREADY_ASKED");
    const mine = await api.get("/api/v2/my/data-requests").set(auth(parent));
    expect(mine.body.map((x: { id: string }) => x.id)).toEqual([copyId]);
    expect((await api.get("/api/v2/my/data-requests").set(auth(otherParent))).body).toEqual([]);
    expect((await api.get("/api/v2/privacy/requests").set(auth(teacher))).status).toBe(403);
    const open = await api.get("/api/v2/privacy/requests").set(auth(admin));
    expect(open.body.map((x: { id: string }) => x.id)).toContain(copyId);
  });

  it("a copy is made by the worker, told to the parent, and downloaded only by them and the school", async () => {
    const done = await api.post(`/api/v2/privacy/requests/${copyId}/answer`).set(auth(admin)).send({ action: "done" });
    expect(done.body.error.code).toBe("MAKE_THE_COPY");
    const made = await api.post(`/api/v2/privacy/requests/${copyId}/copy`).set(auth(admin));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.status).toBe("working");
    expect((await api.get(`/api/v2/my/data-requests/${copyId}/file`).set(auth(parent))).body.error.code).toBe("COPY_NOT_READY");

    const out = await app.get(PrivacyService).runCopy(w.A.id, copyId);
    expect(out).toMatchObject({ files: 0 });
    const mine = await api.get("/api/v2/my/data-requests").set(auth(parent));
    expect(mine.body[0]).toMatchObject({ status: "done", copyReady: true, handledBy: "Admin A" });
    expect((await inbox(w.people.parent.id))[0]).toMatchObject({ title: "Your copy of Aarav's data is ready", category: "notice" });

    expect((await api.get(`/api/v2/my/data-requests/${copyId}/file`).set(auth(otherParent))).status).toBe(404);
    expect((await api.get(`/api/v2/privacy/requests/${copyId}/file`).set(auth(admin))).status).toBe(200);
    const link = await api.get(`/api/v2/my/data-requests/${copyId}/file`).set(auth(parent));
    expect(link.status, JSON.stringify(link.body)).toBe(200);
    const zip = await request(app.getHttpServer())
      .get(pathOf(link.body.url))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(zip.status).toBe(200);
    const files = unzipSync(new Uint8Array(zip.body as Buffer));
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        "README.txt",
        "child.csv",
        "family.csv",
        "classes.csv",
        "attendance.csv",
        "marks.csv",
        "fee-receipts.csv",
        "messages-to-you.csv",
        "privacy-notice-accepted.csv",
      ]),
    );
    const child = strFromU8(files["child.csv"]!);
    expect(child).toContain("Aarav Gupta");
    expect(child).toContain("2014-05-02");
    expect(strFromU8(files["family.csv"]!)).toContain(w.people.parent.phone!);
    expect(strFromU8(files["classes.csv"]!)).toContain("6 A,1,Studying");
    expect(strFromU8(files["privacy-notice-accepted.csv"]!)).toContain(PRIVACY_VERSION);
    // nothing about the other family
    expect(
      Object.values(files)
        .map((f) => strFromU8(f))
        .join("\n"),
    ).not.toContain("Riya");
  });

  it("a correction is answered with a reply; a refusal needs a reason; an answered request stays answered", async () => {
    const r = await api
      .post("/api/v2/my/data-requests")
      .set(auth(parent))
      .send({ studentId: aarav, kind: "correct", details: "Date of birth is 2 June 2014, not 2 May." });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const no = await api.post(`/api/v2/privacy/requests/${r.body.id}/answer`).set(auth(admin)).send({ action: "decline" });
    expect(no.status).toBe(422);
    const yes = await api.post(`/api/v2/privacy/requests/${r.body.id}/answer`).set(auth(admin)).send({ action: "done", reply: "Changed to 2 June 2014." });
    expect(yes.status, JSON.stringify(yes.body)).toBe(201);
    expect(yes.body).toMatchObject({ status: "done", reply: "Changed to 2 June 2014.", handledBy: "Admin A" });
    expect((await inbox(w.people.parent.id))[0]).toMatchObject({ title: "Your request about Aarav: done", body: "Changed to 2 June 2014." });
    const twice = await api.post(`/api/v2/privacy/requests/${r.body.id}/answer`).set(auth(admin)).send({ action: "decline", reply: "No" });
    expect(twice.body.error.code).toBe("REQUEST_CLOSED");
    const closed = await api.get("/api/v2/privacy/requests?status=closed").set(auth(admin));
    expect(closed.body.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([r.body.id, copyId]));
  });
});

describe("deleting a family's data", () => {
  let eraseId = "";

  it("is recorded by the office for one of the child's own parents", async () => {
    const wrong = await api.post("/api/v2/privacy/requests").set(auth(admin)).send({ studentId: riya, kind: "erase", guardianUserId: w.people.parent.id });
    expect(wrong.status).toBe(422);
    const r = await api
      .post("/api/v2/privacy/requests")
      .set(auth(admin))
      .send({ studentId: riya, kind: "erase", guardianUserId: riyaParentId, details: "Asked at the office" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.requestedBy).toMatchObject({ id: riyaParentId, name: "Mother of Riya" });
    eraseId = r.body.id;
    expect((await api.post(`/api/v2/privacy/requests/${eraseId}/answer`).set(auth(admin)).send({ action: "done" })).body.error.code).toBe("ERASE_INSTEAD");
  });

  it("waits until the child has left, then removes the details and keeps what the law needs", async () => {
    const early = await api.get(`/api/v2/privacy/requests/${eraseId}/erase`).set(auth(admin));
    expect(early.body).toMatchObject({ allowed: false });
    expect(early.body.reason).toContain("Riya Das is still studying here");
    expect((await api.post(`/api/v2/privacy/requests/${eraseId}/erase`).set(auth(admin)).send({ confirm: riyaAdmission })).body.error.code).toBe(
      "CANNOT_ERASE",
    );

    const left = await api
      .put(`/api/v2/students/${riya}/status`)
      .set(auth(admin))
      .send({ status: "left", leftOn: todayIn("Asia/Kolkata"), reason: "Moved to Pune" });
    expect(left.status, JSON.stringify(left.body)).toBe(200);
    const ready = await api.get(`/api/v2/privacy/requests/${eraseId}/erase`).set(auth(admin));
    expect(ready.body).toMatchObject({ allowed: true, reason: null });
    expect(ready.body.keeps.join(" ")).toContain("Fee receipts");

    expect((await api.post(`/api/v2/privacy/requests/${eraseId}/erase`).set(auth(admin)).send({ confirm: "nope" })).status).toBe(422);
    const r = await api.post(`/api/v2/privacy/requests/${eraseId}/erase`).set(auth(admin)).send({ confirm: riyaAdmission.toLowerCase() });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ status: "done", student: { name: "Removed student", admissionNo: riyaAdmission, erased: true } });
    // what was written about her goes with her details; the school's answer stays
    expect(r.body.details).toBeNull();
    expect(r.body.reply).toContain("deleted");

    const s = await w.db.school(w.A.id, (tx) => tx.student.findUniqueOrThrow({ where: { id: riya } }));
    expect(s).toMatchObject({ name: "Removed student", dateOfBirth: null, address: null, leftReason: null, admissionNo: riyaAdmission });
    expect(s.erasedAt).toBeTruthy();
    const links = await w.db.school(w.A.id, (tx) => tx.studentGuardian.count({ where: { schoolId: w.A.id, studentId: riya } }));
    expect(links).toBe(0);
    // Riya's mother had no other child and no other school: anonymous, signed out, gone from the school
    const mother = await w.db.platform((tx) => tx.user.findUniqueOrThrow({ where: { id: riyaParentId } }));
    expect(mother).toMatchObject({ name: "Removed person", phone: null, email: null, active: false });
    const member = await w.db.school(w.A.id, (tx) => tx.membership.count({ where: { schoolId: w.A.id, userId: riyaParentId } }));
    expect(member).toBe(0);
    expect((await api.get("/api/v2/my/privacy").set(auth(otherParent))).status).toBe(401);

    // the audit entry doesn't repeat the name; the access log stays
    const log = await w.db.school(w.A.id, (tx) => tx.auditLog.findFirstOrThrow({ where: { schoolId: w.A.id, action: "privacy.erase" } }));
    expect(log.subject).toBe(`Removed student (${riyaAdmission})`);
    expect(JSON.stringify(log)).not.toContain("Riya");
    const views = await api.get(`/api/v2/privacy/access-log?studentId=${riya}`).set(auth(admin));
    expect(views.body.items[0].student.name).toBe("Removed student");

    expect((await api.post(`/api/v2/privacy/requests/${eraseId}/erase`).set(auth(admin)).send({ confirm: riyaAdmission })).body.error.code).toBe(
      "REQUEST_CLOSED",
    );
  });
});

describe("old copies", () => {
  it("are deleted after their keep date", async () => {
    await w.db.school(w.A.id, (tx) => tx.dataRequest.update({ where: { id: copyId }, data: { expiresAt: new Date(Date.now() - 60_000) } }));
    expect((await api.get(`/api/v2/my/data-requests/${copyId}/file`).set(auth(parent))).body.error.code).toBe("COPY_EXPIRED");
    const out = await app.get(PrivacyService).expireCopies();
    expect(out.expired).toBeGreaterThanOrEqual(1);
    const r = await w.db.school(w.A.id, (tx) => tx.dataRequest.findUniqueOrThrow({ where: { id: copyId } }));
    expect(r.fileId).toBeNull();
    expect((await api.get("/api/v2/my/data-requests").set(auth(parent))).body.find((x: { id: string }) => x.id === copyId).copyReady).toBe(false);
  });
});
