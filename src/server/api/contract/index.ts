import type { ApiSurface } from "@/server/api/versions";
import type { Operation } from "./define";
import { authOps } from "./auth";
import { appOps, configOp, inboxOps } from "./shared";
import { adminOps } from "./admin";
import { teacherOps } from "./teacher";
import { familyOps } from "./family";

export type SurfaceVersion = { surface: ApiSurface; version: string; description: string; ops: Operation[] };

/**
 * Every published surface version and its operations. The OpenAPI files in `openapi/` and the
 * typed client in `packages/api-client` are generated from this (`npm run api:spec`).
 */
export const SURFACE_VERSIONS: SurfaceVersion[] = [
  {
    surface: "auth",
    version: "v1",
    description: "Sign-in for every client: OTP for the parent and teacher apps, employee ID and password for teachers, token refresh, and the app lock (PIN and fingerprint).",
    ops: authOps,
  },
  {
    surface: "platform",
    version: "v1",
    description: "The VPS platform console (all schools). The console itself runs on server actions; this surface carries the shared app endpoints.",
    ops: [configOp("platform")],
  },
  {
    surface: "admin",
    version: "v1",
    description: "The school admin panel (one school). The panel itself runs on server actions; this surface is for integrations and automation.",
    ops: [configOp("admin"), ...inboxOps, ...adminOps],
  },
  {
    surface: "teacher",
    version: "v1",
    description: "The teacher app: one school, the teacher's own classes and subjects. Today's periods and tasks, attendance, marks and parent requests.",
    ops: [configOp("teacher"), ...inboxOps, ...appOps, ...teacherOps],
  },
  {
    surface: "family",
    version: "v1",
    description:
      "The parent and student apps, common and branded. Every call names the student, and the server checks the student is in the token's scope; that one rule makes the sibling switch and the cross-school view work with one API.",
    ops: [configOp("family"), ...inboxOps, ...appOps, ...familyOps],
  },
];

export type { Operation } from "./define";
