import { eq } from "drizzle-orm";
import { api, body } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { db } from "@/server/db/client";
import { users } from "@/server/core/identity/schema";
import { loginStatus, setPassword, turnOff } from "@/server/core/identity/student-login";
import { familyBodies } from "@/server/api/contract/family";
import { isUuid } from "@/lib/utils";

/**
 * The child's own login, managed by a parent (doc "Login methods": "Student (optional, senior
 * classes) · Admission number + password set by the parent"). A student's own token is refused.
 */
async function parent(sub: string) {
  const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, sub));
  return u?.name ?? "Parent";
}

/** GET /api/family/v1/students/{id}/login — whether it can be set up, and how it stands. */
export const GET = api({ surface: "family", parentsOnly: true }, async ({ claims, params }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  return withStudentApi(claims!, params.id, (tx, schoolId) => loginStatus(tx, schoolId, params.id));
});

/** PUT /api/family/v1/students/{id}/login { password } — set or change it; a change signs the child out everywhere. */
export const PUT = api({ surface: "family", parentsOnly: true }, async ({ claims, params, req, ip }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  const { password } = await body(req, familyBodies.studentPassword);
  const name = await parent(claims!.sub);
  return withStudentApi(claims!, params.id, (tx, schoolId) => setPassword(tx, { userId: claims!.sub, name, surface: "family", ip }, schoolId, params.id, password));
});

/** DELETE /api/family/v1/students/{id}/login — turn it off. */
export const DELETE = api({ surface: "family", parentsOnly: true }, async ({ claims, params, ip }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  const name = await parent(claims!.sub);
  return withStudentApi(claims!, params.id, (tx, schoolId) => turnOff(tx, { userId: claims!.sub, name, surface: "family", ip }, schoolId, params.id));
});
