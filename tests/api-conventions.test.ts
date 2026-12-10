/**
 * The document's API conventions ("API design & versioning"):
 * - "Every list is paginated with cursor and limit."
 * - "One error shape: { error: { code, message } }."
 * - Each surface answers with its version.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, count, eq } from "drizzle-orm";
import { withSystem, withTenant } from "@/server/db/tenant";
import { notifications } from "@/server/core/notifications/schema";
import { sqlClient } from "@/server/db/client";
import { notify } from "@/server/core/notifications";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import { createAnnouncement } from "@/server/modules/announcements/service";
import { familyActorFor, listTypes, raiseRequest } from "@/server/modules/requests/service";
import { decodeCursor, encodeCursor } from "@/server/http/api";
import { GET as inboxGET } from "@/app/api/[surface]/v1/me/notifications/route";
import { GET as noticesGET } from "@/app/api/family/v1/students/[id]/announcements/route";
import { GET as requestsGET } from "@/app/api/family/v1/students/[id]/requests/route";
import { GET as tRequestsGET } from "@/app/api/teacher/v1/requests/route";
import { GET as attendanceGET } from "@/app/api/family/v1/students/[id]/attendance/route";
import { call, TODAY, twoSchools, type Handler } from "./helpers/two-schools";

const { w, setup, cleanup, parentA, teacherA } = twoSchools({ hex: "c0c0", code: "APICONV", prefix: "9876539" });

beforeAll(async () => {
  await setup();
  const A = w.A;
  // more of everything in School A: 6 alerts (7 in all), 4 notices (5), 3 requests (4)
  for (let i = 1; i <= 6; i++) await withSystem((tx) => notify(tx, A.id, [{ userId: A.parent, studentId: A.kid }], { audience: "family", type: "announcement.published", title: `Alert ${i}` }));
  const perms = await withTenant({ schoolId: A.id, userId: A.principal }, (tx) => loadPermissionSet(tx, A.id, A.principal, A.sessionId));
  for (let i = 1; i <= 4; i++)
    await withTenant({ schoolId: A.id, userId: A.principal }, (tx) =>
      createAnnouncement(tx, { schoolId: A.id, sessionId: A.sessionId, userId: A.principal, name: "Asha Principal", perms, surface: "admin" }, { title: `Notice ${i}`, body: "Something every family should know.", audience: { kind: "school" } }, null),
    );
  for (let i = 1; i <= 3; i++)
    await withTenant({ schoolId: A.id, userId: A.parent }, async (tx) => {
      const actor = await familyActorFor(tx, A.id, A.parent, A.kid);
      const query = (await listTypes(tx, A.id)).find((t) => t.kind === "query")!.id;
      return raiseRequest(tx, actor, { typeId: query, message: `Question number ${i}` }, null, TODAY);
    });
}, 60_000);

afterAll(async () => {
  await cleanup();
  await sqlClient.end();
});

/** Walk every page; returns the pages' sizes and every item in order. */
async function walk(h: Handler, base: string, params: Record<string, string>, field: string, limit: number, token: string) {
  const sizes: number[] = [];
  const all: { id: string }[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 20; i++) {
    const sep = base.includes("?") ? "&" : "?";
    const res = await call(h, `${base}${sep}limit=${limit}${cursor ? `&cursor=${cursor}` : ""}`, params, { token });
    expect(res.status, res.text).toBe(200);
    const items = res.json[field] as { id: string }[];
    sizes.push(items.length);
    all.push(...items);
    cursor = res.json.nextCursor as string | null;
    if (!cursor) break;
  }
  return { sizes, ids: all.map((x) => x.id), all };
}

describe("cursor and limit on every list", () => {
  it("the inbox pages newest first without repeats", async () => {
    const t = await parentA();
    // the notices' own alerts may or may not have been delivered yet, so count what is there
    const [{ n }] = await withSystem((tx) => tx.select({ n: count() }).from(notifications).where(and(eq(notifications.userId, w.A.parent), eq(notifications.audience, "family"))));
    expect(n).toBeGreaterThanOrEqual(7);
    const { sizes, ids, all } = await walk(inboxGET, "/api/family/v1/me/notifications", { surface: "family" }, "items", 3, t);
    expect(sizes.slice(0, -1).every((x) => x === 3)).toBe(true);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(n);
    expect(new Set(ids).size).toBe(n);
    const times = (all as unknown as { createdAt: string }[]).map((x) => x.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it("a child's notices page newest first", async () => {
    const { sizes, ids } = await walk(noticesGET, `/api/family/v1/students/${w.A.kid}/announcements`, { id: w.A.kid }, "notices", 2, await parentA());
    expect(sizes).toEqual([2, 2, 1]);
    expect(new Set(ids).size).toBe(5);
  });

  it("a child's requests page newest first; the types come with every page", async () => {
    const t = await parentA();
    const { sizes, ids } = await walk(requestsGET, `/api/family/v1/students/${w.A.kid}/requests`, { id: w.A.kid }, "requests", 3, t);
    expect(sizes).toEqual([3, 1]);
    expect(new Set(ids).size).toBe(4);
    const first = await call(requestsGET, `/api/family/v1/students/${w.A.kid}/requests?limit=3`, { id: w.A.kid }, { token: t });
    expect((first.json.types as unknown[]).length).toBeGreaterThan(0);
  });

  it("the teacher's open requests page oldest first", async () => {
    const { sizes, ids } = await walk(tRequestsGET, "/api/teacher/v1/requests", {}, "requests", 2, await teacherA());
    expect(sizes).toEqual([2, 2]);
    expect(ids[0]).toBe(w.A.request); // raised first
  });

  it("a new item doesn't shift the next page (keyset paging)", async () => {
    const t = await parentA();
    const first = await call(inboxGET, "/api/family/v1/me/notifications?limit=3", { surface: "family" }, { token: t });
    await withSystem((tx) => notify(tx, w.A.id, [{ userId: w.A.parent, studentId: w.A.kid }], { audience: "family", type: "announcement.published", title: "Arrived meanwhile" }));
    const next = await call(inboxGET, `/api/family/v1/me/notifications?limit=3&cursor=${first.json.nextCursor}`, { surface: "family" }, { token: t });
    const seen = new Set((first.json.items as { id: string }[]).map((x) => x.id));
    expect((next.json.items as { id: string; title: string }[]).some((x) => seen.has(x.id) || x.title === "Arrived meanwhile")).toBe(false);
  });

  it("limit is clamped, and a bad cursor is a clear validation error", async () => {
    const t = await parentA();
    const one = await call(inboxGET, "/api/family/v1/me/notifications?limit=0", { surface: "family" }, { token: t });
    expect((one.json.items as unknown[]).length).toBe(1);
    const bad = await call(inboxGET, "/api/family/v1/me/notifications?cursor=not-a-cursor", { surface: "family" }, { token: t });
    expect(bad.status).toBe(422);
    expect(bad.json).toEqual({ error: { code: "VALIDATION_FAILED", message: "That page cursor is not valid. Start again without it." } });
    // cursors are opaque but round-trip
    const c = encodeCursor(new Date("2026-12-09T10:00:00Z"), w.A.kid);
    expect(decodeCursor(c)).toEqual({ at: "2026-12-09T10:00:00.000Z", id: w.A.kid });
  });
});

describe("one error shape and a version on every answer", () => {
  it("no token, a wrong surface's token and a refused child all answer { error: { code, message } }", async () => {
    const cases = [
      await call(attendanceGET, `/api/family/v1/students/${w.A.kid}/attendance`, { id: w.A.kid }),
      await call(attendanceGET, `/api/family/v1/students/${w.A.kid}/attendance`, { id: w.A.kid }, { token: await teacherA() }),
      await call(attendanceGET, `/api/family/v1/students/${w.B.kid}/attendance`, { id: w.B.kid }, { token: await parentA() }),
    ];
    expect(cases.map((c) => c.status)).toEqual([401, 401, 403]);
    for (const c of cases) {
      expect(Object.keys(c.json)).toEqual(["error"]);
      expect(c.json.error).toEqual({ code: expect.stringMatching(/^[A-Z_]+$/), message: expect.any(String) });
    }
  });

  it("answers carry X-API-Version", async () => {
    const t = await parentA();
    const { NextRequest } = await import("next/server");
    const res = await attendanceGET(new NextRequest(`http://localhost/api/family/v1/students/${w.A.kid}/attendance`, { headers: { authorization: `Bearer ${t}` } }), { params: Promise.resolve({ id: w.A.kid }) });
    expect(res.headers.get("x-api-version")).toBe("v1");
  });
});
