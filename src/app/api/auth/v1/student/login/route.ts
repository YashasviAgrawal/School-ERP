import { api, body, requireClientId } from "@/server/http/api";
import { studentPasswordLogin } from "@/server/core/identity/service";
import { authBodies } from "@/server/api/contract/auth";

/**
 * POST /api/auth/v1/student/login — a student signs in to the parent app with their admission
 * number and the password a parent set (doc "Login methods"). Read-only, that student only.
 */
export const POST = api({}, async (ctx) => {
  const input = await body(ctx.req, authBodies.studentLogin);
  const s = await studentPasswordLogin({
    clientId: requireClientId(ctx),
    schoolCode: input.schoolCode,
    admissionNo: input.admissionNo,
    password: input.password,
    deviceId: input.deviceId,
    label: input.deviceName,
    ip: ctx.ip,
  });
  return {
    accessToken: s.accessToken,
    refreshToken: s.refreshToken,
    expiresIn: s.expiresIn,
    deviceId: s.deviceId,
    scope: { surface: "family" as const, kind: "student" as const, schoolId: s.claims.sch!, studentIds: s.claims.stu ?? [] },
  };
});
