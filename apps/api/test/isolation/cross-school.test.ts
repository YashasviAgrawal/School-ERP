import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp } from "../app";
import { client, signIn, world, type World } from "../world";
import { type Probe, ROUTES } from "./routes";

/**
 * Lock 3: sign in as School A's admin (every permission) and ask for School
 * B's records by id. Every answer must be 404: never B's data, never a 403
 * that would confirm the id exists.
 */
let app: INestApplication;
let w: World;
let tokenA: string;
let ids: Record<string, string>;

beforeAll(async () => {
  app = await startApp();
  w = await world();
  tokenA = (await signIn(app, w.people.adminA.email!)).accessToken;
  const deviceB = (await signIn(app, w.people.accountantB.email!)).refreshToken.split(".")[1]!;
  const customRole = await w.db.school(w.B.id, (tx) => tx.role.create({ data: { schoolId: w.B.id, name: "B's own role", color: "#059669" } }));
  // School B's activity, so its audit log has rows to leak
  await w.db.school(w.B.id, (tx) =>
    tx.auditLog.create({ data: { schoolId: w.B.id, actorId: w.people.accountantB.id, actorType: "user", action: "role.update", entity: "role", entityId: customRole.id } }),
  );
  // School B's year, class, section and subject, with a teacher assigned
  const academics = await w.db.school(w.B.id, async (tx) => {
    const session = await tx.academicSession.create({ data: { schoolId: w.B.id, name: "2026-27", startsOn: new Date("2026-04-01"), endsOn: new Date("2027-03-31"), status: "current" } });
    const k = await tx.schoolClass.create({ data: { schoolId: w.B.id, sessionId: session.id, name: "Class 6", position: 1 } });
    const section = await tx.section.create({ data: { schoolId: w.B.id, classId: k.id, name: "A", room: "B's room" } });
    const subject = await tx.subject.create({ data: { schoolId: w.B.id, name: "B's subject" } });
    await tx.classSubject.create({ data: { schoolId: w.B.id, classId: k.id, subjectId: subject.id } });
    await tx.teacherAssignment.create({ data: { schoolId: w.B.id, sectionId: section.id, membershipId: w.m.adminB.id, kind: "class_teacher" } });
    return { session: session.id, class: k.id, section: section.id, subject: subject.id };
  });
  ids = {
    device: deviceB,
    role: w.B.roles.teacher,
    customRole: customRole.id,
    member: w.m.accountantB.id,
    user: w.people.accountantB.id,
    ...academics,
  };
});
afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

const schoolRoutes = Object.entries(ROUTES).filter(([, r]) => r.kind === "school") as [string, { kind: "school"; probe: Probe }][];

function fill(text: string) {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (!ids[k]) throw new Error(`no School B fixture for {${k}}: add it in cross-school.test.ts`);
    return ids[k];
  });
}

describe("lock 3: School A asks for School B's records", () => {
  it("has school routes to probe", () => {
    expect(schoolRoutes.length).toBeGreaterThan(0);
  });

  it.each(schoolRoutes)("%s keeps School B's records out of reach", async (_route, rule) => {
    const path = fill(rule.probe.path);
    const body = rule.probe.body === undefined ? {} : JSON.parse(fill(JSON.stringify(rule.probe.body)));
    const api = client(app);
    const method = rule.probe.method.toLowerCase() as "get" | "post" | "put" | "patch" | "delete";
    const res = await api[method](path).set("authorization", `Bearer ${tokenA}`).send(body);
    const seen = `${rule.probe.method} ${path} → ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`;
    if (rule.probe.expect === "no-leak") {
      expect([200, 201], seen).toContain(res.status);
      const text = JSON.stringify(res.body);
      const leaked = Object.entries(ids).filter(([, id]) => text.includes(id)).map(([k]) => k);
      expect(leaked, seen).toEqual([]);
    } else {
      expect(res.status, seen).toBe(404);
    }
  });

  it("School B's records are untouched afterwards", async () => {
    const device = await w.db.school(w.B.id, (tx) => tx.refreshToken.findFirst({ where: { id: ids.device } }));
    expect(device?.revokedAt).toBeNull();
    const member = await w.db.school(w.B.id, (tx) => tx.membership.findFirst({ where: { id: ids.member } }));
    expect(member?.status).toBe("active");
    const role = await w.db.school(w.B.id, (tx) => tx.role.findFirst({ where: { id: ids.customRole } }));
    expect(role?.name).toBe("B's own role");
    const teacher = await w.db.school(w.B.id, (tx) => tx.rolePermission.count({ where: { roleId: ids.role } }));
    expect(teacher).toBeGreaterThan(0);
    const section = await w.db.school(w.B.id, (tx) => tx.section.findFirst({ where: { id: ids.section }, include: { class: true, assignments: true } }));
    expect(section?.room).toBe("B's room");
    expect(section?.class.name).toBe("Class 6");
    expect(section?.assignments).toHaveLength(1);
    const subject = await w.db.school(w.B.id, (tx) => tx.subject.findFirst({ where: { id: ids.subject } }));
    expect(subject?.active).toBe(true);
  });
});
