import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { MODULES, type ModuleKey, permissionInfo } from "@erp/contracts";
import { env } from "../config/env";
import { AppError, Errors } from "../common/errors";
import { AccessService, blockedByPlan, type PlatformAccess, type SchoolAccess } from "./access";
import { ACCESS_KEY, type AccessRule, TEMP_PASSWORD_OK } from "./decorators";
import { verifyJwt } from "./jwt";

export function bearer(req: Request): string | null {
  const h = req.headers.authorization;
  return typeof h === "string" && h.startsWith("Bearer ") ? h.slice(7).trim() || null : null;
}

/**
 * The one guard for every route (registered globally). It reads the route's
 * rule, checks the token, loads the caller from the database, and puts them
 * on req.auth. The school always comes from the token (Lock 1). A route with
 * no rule is refused, so forgetting one can't open it up.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: AccessService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!rule) throw new AppError("ROUTE_NOT_DECLARED", "This route has no access rule.", HttpStatus.FORBIDDEN);
    if (rule.kind === "public") return true;

    const req = ctx.switchToHttp().getRequest<Request & { auth?: SchoolAccess | PlatformAccess }>();
    const token = bearer(req);
    if (!token) throw Errors.unauthenticated();

    if (rule.kind === "platform") {
      const claims = verifyJwt(token, env().JWT_SECRET, { aud: "platform", typ: "access" });
      if (!claims) throw Errors.unauthenticated();
      const who = await this.access.platform(claims.sub);
      if (!who) throw Errors.unauthenticated();
      if (rule.roles && !rule.roles.includes(who.role)) throw Errors.forbidden();
      req.auth = { ...who, familyId: typeof claims.fid === "string" ? claims.fid : null };
      this.checkTemporaryPassword(ctx, who.mustChangePassword);
      return true;
    }

    const claims = verifyJwt(token, env().JWT_SECRET, { aud: "school", typ: "access" });
    if (!claims || typeof claims.sid !== "string" || typeof claims.mid !== "string") throw Errors.unauthenticated();
    const who = await this.access.school({
      userId: claims.sub,
      schoolId: claims.sid,
      membershipId: claims.mid,
      familyId: typeof claims.fid === "string" ? claims.fid : null,
      issuedAt: claims.iat,
    });
    if (!who) throw Errors.unauthenticated();
    req.auth = { ...who, appBrand: typeof claims.app === "string" ? claims.app : null };
    this.checkTemporaryPassword(ctx, who.mustChangePassword);

    if (rule.kind === "member") {
      if (rule.audiences && !rule.audiences.includes(who.audience)) throw Errors.forbidden("open this");
      return true;
    }
    if (rule.anyOf.some((p) => who.permissions[p] !== undefined)) return true;
    const offPlan = rule.anyOf.find((p) => blockedByPlan(who, p));
    if (offPlan) {
      const module = permissionInfo(offPlan)?.module as ModuleKey;
      throw Errors.moduleOff(MODULES[module] ?? "This feature");
    }
    throw Errors.forbidden(describe(rule.anyOf[0]!));
  }

  /** A temporary password opens only the routes marked @TemporaryPasswordOk(). */
  private checkTemporaryPassword(ctx: ExecutionContext, mustChange: boolean) {
    if (!mustChange) return;
    if (this.reflector.getAllAndOverride<boolean | undefined>(TEMP_PASSWORD_OK, [ctx.getHandler(), ctx.getClass()])) return;
    throw new AppError("PASSWORD_CHANGE_REQUIRED", "Choose your own password before going on.", HttpStatus.FORBIDDEN);
  }
}

function describe(p: string) {
  const label = permissionInfo(p)?.label;
  return label ? label.charAt(0).toLowerCase() + label.slice(1) : "do this";
}
