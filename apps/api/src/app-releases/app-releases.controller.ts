import { Body, Controller, Delete, Get, Headers, HttpCode, Injectable, Module, Param, Put, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { Throttle } from "@nestjs/throttler";
import type { Request } from "express";
import { APP_UPDATE_REQUIRED, AppClientBody, AppReleaseBody } from "@erp/contracts";
import type { PlatformAccess } from "../auth/access";
import { PlatformOnly, PlatformUser, Public } from "../auth/decorators";
import { AppError } from "../common/errors";
import { ZodPipe } from "../common/zod.pipe";
import { AppReleasesService, appStamp } from "./app-releases.service";

/** Before anyone signs in: what the calling app should do about its version (the design's /config). */
@Public()
@Controller("public/app-config")
export class PublicAppConfigController {
  constructor(private readonly releases: AppReleasesService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get()
  config(@Headers() headers: Record<string, string | string[] | undefined>) {
    return this.releases.config(appStamp(headers));
  }
}

/** The console: which version of each app still works and which is the newest. Everyone in the team sees it; super admins change it. */
@Controller("platform/app-releases")
export class ConsoleAppReleasesController {
  constructor(private readonly releases: AppReleasesService) {}

  @PlatformOnly()
  @Get()
  list() {
    return this.releases.list();
  }

  @PlatformOnly("super_admin")
  @Put(":brand/:platform")
  set(
    @PlatformUser() who: PlatformAccess,
    @Param("brand") brand: string,
    @Param("platform") platform: string,
    @Body(new ZodPipe(AppReleaseBody)) body: AppReleaseBody,
  ) {
    return this.releases.set(who, brand, platform, body);
  }
}

/** The console: which school each app reaches (a school's own app, that school alone). Super admins register and change them. */
@Controller("platform/app-clients")
export class ConsoleAppClientsController {
  constructor(private readonly releases: AppReleasesService) {}

  @PlatformOnly("super_admin")
  @Put(":brand")
  set(@PlatformUser() who: PlatformAccess, @Param("brand") brand: string, @Body(new ZodPipe(AppClientBody)) body: AppClientBody) {
    return this.releases.setClient(who, brand, body);
  }

  @PlatformOnly("super_admin")
  @Delete(":brand")
  @HttpCode(204)
  remove(@Param("brand") brand: string): Promise<void> {
    return this.releases.removeClient(brand);
  }
}

/**
 * What an app answers to without being up to date: its version check, the
 * health check, renewing its session and signing out. Renewal stays open so a
 * person blocked by "Please update" is still signed in once they have updated
 * (a refused renewal would read as signed out).
 */
const STILL_SERVED = /^\/api\/v2\/(public\/|health\b|auth\/(refresh|sign-out)\b)/;

/**
 * An app below the oldest version that still works is answered 426 on every
 * call, so one left open for days moves to "Please update" on its next call,
 * not only at launch. The admin panel and the console send no app headers.
 */
@Injectable()
export class AppVersionGuard implements CanActivate {
  constructor(private readonly releases: AppReleasesService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== "http") return true;
    const req = context.switchToHttp().getRequest<Request>();
    const stamp = appStamp(req.headers);
    if (!stamp || STILL_SERVED.test(req.originalUrl ?? req.url)) return true;
    if (await this.releases.tooOld(stamp)) {
      throw new AppError(APP_UPDATE_REQUIRED, "This version of the app no longer works. Please update it to carry on.", 426);
    }
    return true;
  }
}

@Module({
  controllers: [PublicAppConfigController, ConsoleAppReleasesController, ConsoleAppClientsController],
  providers: [AppReleasesService, { provide: APP_GUARD, useClass: AppVersionGuard }],
  exports: [AppReleasesService],
})
export class AppReleasesModule {}
