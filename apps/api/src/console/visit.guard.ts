import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
  UseGuards,
  applyDecorators,
  createParamDecorator,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { VISIT_REASON_HEADER, VisitReason } from "@erp/contracts";
import { AppError, Errors } from "../common/errors";
import type { PlatformAccess } from "../auth/access";
import { DB, type Db } from "../db/db.module";
import { logPlatformVisit } from "../platform/access-log";

const VISIT_KEY = "erp:schoolVisit";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Visit = { schoolId: string; reason: string; access: "read" | "write" };
type VisitRequest = Request & { auth?: PlatformAccess; visit?: Visit };

/**
 * Lock 1 for the console: platform users have no school in their token, so a
 * console route that touches a school's own data names the school in its path
 * (`:schoolId`) and says why in the X-ERP-Reason header. This guard checks
 * the school exists (404 otherwise), refuses a missing reason, and writes the
 * visit to that school's platform_access_log before the handler runs. The
 * school sees every row in its audit page.
 */
@Injectable()
export class SchoolVisitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(DB) private readonly db: Db,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const access = this.reflector.get<"read" | "write">(VISIT_KEY, ctx.getHandler()) ?? "read";
    const req = ctx.switchToHttp().getRequest<VisitRequest>();
    const who = req.auth;
    if (who?.kind !== "platform") throw Errors.unauthenticated();

    const schoolId = req.params.schoolId;
    if (typeof schoolId !== "string" || !UUID.test(schoolId)) throw Errors.notFound("School");
    const school = await this.db.platform((tx) => tx.school.findUnique({ where: { id: schoolId }, select: { id: true } }));
    if (!school) throw Errors.notFound("School");

    const raw = req.headers[VISIT_REASON_HEADER];
    const reason = VisitReason.safeParse(decodeHeader(raw));
    if (!reason.success) {
      throw new AppError("REASON_REQUIRED", "Say why you are opening this school. The school can see it.", HttpStatus.BAD_REQUEST);
    }

    const id = (req as { id?: unknown }).id;
    await logPlatformVisit(this.db, {
      platformUserId: who.platformUserId,
      schoolId,
      reason: reason.data,
      access,
      method: req.method,
      path: req.originalUrl.split("?")[0],
      ip: req.ip ?? null,
      requestId: typeof id === "string" ? id : null,
    });
    req.visit = { schoolId, reason: reason.data, access };
    return true;
  }
}

/** A console route into one school's data: needs a reason, and is logged for the school to see. */
export const SchoolVisit = (access: "read" | "write" = "read") => applyDecorators(SetMetadata(VISIT_KEY, access), UseGuards(SchoolVisitGuard));

/** The checked visit (school and reason) on a @SchoolVisit route. */
export const CurrentVisit = createParamDecorator((_: unknown, ctx: ExecutionContext): Visit => {
  const visit = ctx.switchToHttp().getRequest<VisitRequest>().visit;
  if (!visit) throw new Error("@CurrentVisit() used on a route without @SchoolVisit");
  return visit;
});

/** The reason header, URI-encoded so any language survives HTTP; "" when missing or malformed. */
function decodeHeader(raw: string | string[] | undefined) {
  if (typeof raw !== "string") return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}
