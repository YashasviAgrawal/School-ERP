import { z } from "zod";
import { api, body, requireClientId } from "@/server/http/api";
import { getClient } from "@/server/core/platform/schools";
import { familyVerifyOtp, teacherVerifyOtp } from "@/server/core/identity/service";
import { AppError } from "@/server/core/http/errors";

/** POST /api/auth/v1/otp/verify — Verify the OTP; returns tokens scoped to the calling app. */
export const POST = api({}, async (ctx) => {
  const input = await body(
    ctx.req,
    z.object({ mobile: z.string(), code: z.string().length(6), deviceId: z.string().uuid().optional(), deviceName: z.string().max(200).optional(), schoolId: z.string().uuid().optional() }),
  );
  const client = await getClient(requireClientId(ctx));
  if (!client) throw new AppError("UNKNOWN_CLIENT", "This app is not registered.", 400);
  const device = { deviceId: input.deviceId, label: input.deviceName, ip: ctx.ip };
  const s =
    client.type === "family"
      ? await familyVerifyOtp({ mobile: input.mobile, code: input.code, clientId: client.id, ...device })
      : await teacherVerifyOtp({ mobile: input.mobile, code: input.code, schoolId: input.schoolId, ...device });
  return {
    accessToken: s.accessToken,
    refreshToken: s.refreshToken,
    expiresIn: s.expiresIn,
    deviceId: s.deviceId,
    scope: { surface: s.claims.srf, schoolId: s.claims.sch ?? null, studentIds: s.claims.stu ?? [] },
  };
});
