import { z } from "zod";
import { api, body } from "@/server/http/api";
import { staffPasswordLogin } from "@/server/core/identity/service";

/** POST /api/auth/v1/password/login — Teacher: employee ID + password (school code first). */
export const POST = api({}, async (ctx) => {
  const input = await body(ctx.req, z.object({ schoolCode: z.string(), employeeId: z.string(), password: z.string(), deviceId: z.string().uuid().optional() }));
  const res = await staffPasswordLogin({ surface: "teacher", schoolCode: input.schoolCode, identifier: input.employeeId, password: input.password, ip: ctx.ip, deviceId: input.deviceId });
  if (res.kind !== "session") throw new Error("unexpected");
  const s = res.session;
  return { accessToken: s.accessToken, refreshToken: s.refreshToken, expiresIn: s.expiresIn, deviceId: s.deviceId, scope: { surface: "teacher", schoolId: s.claims.sch } };
});
