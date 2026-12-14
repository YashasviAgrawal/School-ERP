import { api, body, requireClientId } from "@/server/http/api";
import { getClient } from "@/server/core/platform/schools";
import { familyRequestOtp, teacherRequestOtp } from "@/server/core/identity/service";
import { AppError } from "@/server/core/http/errors";
import { authBodies } from "@/server/api/contract/auth";

/** POST /api/auth/v1/otp/send — Send an OTP to a mobile number. */
export const POST = api({}, async (ctx) => {
  const { mobile } = await body(ctx.req, authBodies.otpSend);
  const client = await getClient(requireClientId(ctx));
  if (!client) throw new AppError("UNKNOWN_CLIENT", "This app is not registered.", 400);
  const res =
    client.type === "family"
      ? await familyRequestOtp({ mobile, clientId: client.id, ip: ctx.ip })
      : client.type === "teacher"
        ? await teacherRequestOtp({ mobile, ip: ctx.ip })
        : (() => {
            throw new AppError("OTP_NOT_SUPPORTED", "Use password login for this app.", 400);
          })();
  return { expiresInSec: res.expiresInSec, maskedMobile: res.maskedMobile, ...(res.devCode ? { devCode: res.devCode } : {}) };
});
