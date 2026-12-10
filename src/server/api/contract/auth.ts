import { z } from "zod";
import { credentialJson } from "@/server/core/identity/fingerprint";
import { op } from "./define";
import { Ok, Tokens, Uuid, WebAuthnOptions } from "./common";

/** /api/auth/v1: sign-in, tokens and the app lock, for every client. */
const AppSurface = z.enum(["teacher", "family"]);

export const authBodies = {
  otpSend: z.object({ mobile: z.string().min(10).describe("10-digit Indian mobile number") }),
  otpVerify: z.object({
    mobile: z.string(),
    code: z.string().length(6),
    deviceId: z.uuid().optional().describe("Send the deviceId from an earlier sign-in to keep this phone's app lock"),
    deviceName: z.string().max(200).optional().describe("Shown under Signed-in devices, e.g. Pixel 7"),
    schoolId: z.uuid().optional().describe("Teacher app: the school to sign in to, when the mobile is on the staff of more than one"),
  }),
  passwordLogin: z.object({ schoolCode: z.string(), employeeId: z.string(), password: z.string(), deviceId: z.uuid().optional() }),
  studentLogin: z.object({
    schoolCode: z.string().optional().describe("The common VPS app: the student's school code. A school's own app leaves it out (its X-Client-Id names the school)"),
    admissionNo: z.string().min(1).max(40),
    password: z.string().min(1).max(64),
    deviceId: z.uuid().optional(),
    deviceName: z.string().max(200).optional(),
  }),
  refresh: z.object({ refreshToken: z.string(), surface: z.enum(["teacher", "family", "admin", "platform"]) }),
  logout: z.object({ refreshToken: z.string() }),
  pinUnlock: z.object({ refreshToken: z.string(), surface: AppSurface, pin: z.string().max(8) }),
  pinForgot: z.object({ refreshToken: z.string(), surface: AppSurface }),
  fingerprintOptions: z.object({ refreshToken: z.string(), surface: AppSurface }),
  fingerprintUnlock: z.object({ refreshToken: z.string(), surface: AppSurface, credential: credentialJson }),
};

const Session = Tokens.extend({
  deviceId: Uuid.describe("Keep it: send it again at the next sign-in on this phone"),
  scope: z.object({
    surface: z.enum(["teacher", "family"]),
    schoolId: Uuid.nullable().describe("Teacher app: the school; family apps: null (a parent may have children in several schools)"),
    studentIds: z.array(Uuid).optional().describe("Family apps: the children this login may see"),
  }),
});

export const authOps = [
  op({
    id: "sendOtp",
    method: "post",
    path: "/otp/send",
    tag: "Sign-in",
    summary: "Send an OTP to a mobile number",
    description: "The family app and the teacher app sign in with a one-time code sent by SMS. Rate-limited per mobile and per IP.",
    auth: false,
    clientId: true,
    body: authBodies.otpSend,
    response: z.object({
      expiresInSec: z.number().int(),
      maskedMobile: z.string().describe("e.g. 98••••••10, to show on the code screen"),
      devCode: z.string().optional().describe("Development only: the code itself"),
    }),
    errors: [400, 404, 422, 429],
  }),
  op({
    id: "verifyOtp",
    method: "post",
    path: "/otp/verify",
    tag: "Sign-in",
    summary: "Verify the OTP; returns tokens scoped to the calling app",
    description: "A branded school app is scoped to its school's children; the common VPS app to every linked child.",
    auth: false,
    clientId: true,
    body: authBodies.otpVerify,
    response: Session,
    errors: [400, 401, 404, 409, 422, 429],
  }),
  op({
    id: "passwordLogin",
    method: "post",
    path: "/password/login",
    tag: "Sign-in",
    summary: "Teacher app: sign in with school code, employee ID and password",
    auth: false,
    body: authBodies.passwordLogin,
    response: Session.extend({ scope: z.object({ surface: z.literal("teacher"), schoolId: Uuid }) }),
    errors: [401, 422, 429],
  }),
  op({
    id: "studentLogin",
    method: "post",
    path: "/student/login",
    tag: "Sign-in",
    summary: "Parent app: a student signs in with admission number and the password a parent set",
    description:
      "Only when the school allows student login for the student's class and a parent has set a password. The token is for the family surface with `kind: student`: that one student, read-only (writes answer 403 STUDENT_READ_ONLY; requests, notices and the privacy notice answer 403 PARENTS_ONLY). A student login has no app lock. Rate-limited per admission number and per IP.",
    auth: false,
    clientId: true,
    body: authBodies.studentLogin,
    response: Session.extend({
      scope: z.object({
        surface: z.literal("family"),
        kind: z.literal("student"),
        schoolId: Uuid,
        studentIds: z.array(Uuid).describe("Just the student"),
      }),
    }),
    errors: [400, 401, 403, 404, 422, 429],
  }),
  op({
    id: "refreshToken",
    method: "post",
    path: "/token/refresh",
    tag: "Tokens",
    summary: "Rotate the refresh token and get a new access token",
    description: "423 PIN_REQUIRED when the phone has an app lock and has been away longer than its lock time: show the PIN pad and call /pin/unlock.",
    auth: false,
    body: authBodies.refresh,
    response: Tokens,
    errors: [401, 422, 423],
  }),
  op({ id: "logout", method: "post", path: "/logout", tag: "Tokens", summary: "Sign this device out (revokes its refresh token)", auth: false, body: authBodies.logout, response: Ok, errors: [422] }),
  op({
    id: "unlockWithPin",
    method: "post",
    path: "/pin/unlock",
    tag: "App lock",
    summary: "Open the app with its 4-digit PIN",
    description: "A wrong PIN is 401 PIN_WRONG with `details.triesLeft`; the fifth is 401 PIN_LOCKED_OUT and the phone must sign in again.",
    auth: false,
    body: authBodies.pinUnlock,
    response: Tokens,
    errors: [401, 409, 422],
  }),
  op({ id: "forgotPin", method: "post", path: "/pin/forgot", tag: "App lock", summary: "Forgot PIN: sign this phone out and clear its PIN", auth: false, body: authBodies.pinForgot, response: Ok, errors: [401, 422] }),
  op({
    id: "fingerprintUnlockOptions",
    method: "post",
    path: "/fingerprint/options",
    tag: "App lock",
    summary: "WebAuthn request options for opening the app with the fingerprint",
    description: "409 FINGERPRINT_NOT_SET when the phone only has a PIN.",
    auth: false,
    body: authBodies.fingerprintOptions,
    response: WebAuthnOptions,
    errors: [401, 409, 422],
  }),
  op({
    id: "unlockWithFingerprint",
    method: "post",
    path: "/fingerprint/unlock",
    tag: "App lock",
    summary: "Open the app with the fingerprint",
    description: "One that doesn't verify is 401 FINGERPRINT_FAILED with `details.triesLeft`, counted with wrong PINs.",
    auth: false,
    body: authBodies.fingerprintUnlock,
    response: Tokens,
    errors: [400, 401, 409, 422],
  }),
];
