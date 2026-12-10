import { z } from "zod";

/**
 * Building blocks of the REST contracts (doc, "API design & versioning" → Conventions):
 * JSON with camelCase fields, UUID ids, ISO 8601 dates, one error shape, cursor pagination.
 */
export const Uuid = z.uuid();
export const IsoDate = z.iso.date().describe("A calendar day, YYYY-MM-DD, in the school's time zone");
export const IsoDateTime = z.iso.datetime().describe("A moment in UTC, ISO 8601");
export const Time = z.string().describe("A time of day, HH:MM, in the school's time zone");
export const Ok = z.object({ ok: z.literal(true) });
export const Cursor = z.string().nullable().describe("Send back as `cursor` for the next page; null on the last page");

/** One error shape for every endpoint. `code` is stable; `message` is in the caller's language where translated. */
export const ErrorBody = z.object({
  error: z.object({
    code: z.string().describe("Stable, e.g. ATTENDANCE_ALREADY_SUBMITTED"),
    message: z.string(),
    details: z.unknown().optional().describe("Field errors for VALIDATION_FAILED, `triesLeft` for PIN_WRONG, …"),
  }),
});

export const Tokens = z.object({
  accessToken: z.string().describe("Bearer token for the surface's endpoints; short-lived"),
  refreshToken: z.string().describe("Rotated on every refresh; keep it in secure storage"),
  expiresIn: z.number().int().describe("Seconds until the access token expires"),
});

/** A school year a family can open (doc: past years read-only). */
export const SchoolYear = z.object({
  sessionId: Uuid,
  name: z.string().describe("e.g. 2026-27"),
  startDate: IsoDate,
  endDate: IsoDate,
  current: z.boolean(),
  readOnly: z.boolean().describe("Past years can be read but not changed"),
  classLabel: z.string().nullable().describe("The child's class that year, e.g. 7-B"),
  asOf: IsoDate.describe("The day the year is shown on: today, or the last day the child was in school that year"),
});

export const AppLock = z.object({
  set: z.boolean().describe("This phone has a PIN"),
  setAt: IsoDateTime.nullable(),
  offer: z.boolean().describe("Show the offer to set a PIN after sign-in"),
  fingerprint: z.boolean().describe("The phone also opens with its fingerprint sensor"),
  lockAfterMinutes: z.number().int(),
});

export const PushStatus = z.object({
  on: z.boolean().describe("This phone gets alerts"),
  kind: z.enum(["web", "fcm"]).nullable().describe("How: the installed app's web-push subscription, or a native app's FCM token"),
  setAt: IsoDateTime.nullable(),
  webPushKey: z.string().nullable().describe("The VAPID public key to subscribe with (applicationServerKey); null when web push isn't set up"),
});

/** WebAuthn options are passed straight to the platform's credential API; their fields follow the WebAuthn spec. */
export const WebAuthnOptions = z.record(z.string(), z.unknown()).describe("PublicKeyCredential options (WebAuthn Level 3), JSON-encoded");

export const Student = z.object({ id: Uuid, name: z.string(), photoUrl: z.string().nullable(), label: z.string().nullable().describe("Class and section, e.g. 7-B") });
