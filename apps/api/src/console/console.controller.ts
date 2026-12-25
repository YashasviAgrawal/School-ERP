import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Inject, Module, Param, Patch, Post, Put, Query, Redirect, Req } from "@nestjs/common";
import { createHash, timingSafeEqual } from "node:crypto";
import { SkipThrottle, Throttle } from "@nestjs/throttler";
import type { Request } from "express";
import { z } from "zod";
import {
  AddPlatformUser,
  CreateSchool,
  FirstAdmin,
  LogoConfirm,
  LogoUpload,
  PersonLookup,
  PlanInput,
  SchoolsQuery,
  SetSchoolPlan,
  SetSchoolStatus,
  SignOutEveryone,
  UpdatePlan,
  UpdatePlatformUser,
  UpdateSchool,
} from "@erp/contracts";
import { Errors } from "../common/errors";
import { env } from "../config/env";
import { ZodPipe } from "../common/zod.pipe";
import type { PlatformAccess, SchoolAccess } from "../auth/access";
import { Member, Permission, PlatformOnly, PlatformUser, Public } from "../auth/decorators";
import { DB, type Db } from "../db/db.module";
import { type Actor, ConsoleService } from "./console.service";
import { ExportService } from "./export.service";
import { TeamService } from "./team.service";
import { CurrentVisit, SchoolVisit, SchoolVisitGuard, type Visit } from "./visit.guard";

function actor(who: PlatformAccess, req: Request): Actor {
  const id = (req as { id?: unknown }).id;
  return { who, ip: req.ip ?? null, requestId: typeof id === "string" ? id : null };
}

const Availability = z.object({ code: z.string().max(40).optional(), slug: z.string().max(60).optional() });
const Cursor = z.object({ cursor: z.string().max(60).optional() });

/**
 * The console's schools. Reading the school records, counts and the visit log
 * is open to the whole platform team; changing a school is for super admins
 * and onboarding; anything inside a school's own data names the school in the
 * path and needs a reason (@SchoolVisit), which the school can see.
 */
@Controller("platform")
export class ConsoleSchoolsController {
  constructor(
    private readonly console: ConsoleService,
    private readonly exporter: ExportService,
  ) {}

  @PlatformOnly()
  @Get("overview")
  overview() {
    return this.console.overview();
  }

  @PlatformOnly()
  @Get("schools")
  list(@Query(new ZodPipe(SchoolsQuery)) q: z.infer<typeof SchoolsQuery>) {
    return this.console.list(q);
  }

  @PlatformOnly("super_admin", "onboarding")
  @Get("schools/availability")
  availability(@Query(new ZodPipe(Availability)) q: z.infer<typeof Availability>) {
    return this.console.availability(q);
  }

  @PlatformOnly("super_admin", "onboarding")
  @Post("schools")
  create(@PlatformUser() who: PlatformAccess, @Req() req: Request, @Body(new ZodPipe(CreateSchool)) body: z.infer<typeof CreateSchool>) {
    return this.console.create(actor(who, req), body);
  }

  @PlatformOnly()
  @Get("schools/:schoolId")
  detail(@Param("schoolId") id: string) {
    return this.console.detail(id);
  }

  @PlatformOnly("super_admin", "onboarding")
  @Patch("schools/:schoolId")
  update(
    @PlatformUser() who: PlatformAccess,
    @Req() req: Request,
    @Param("schoolId") id: string,
    @Body(new ZodPipe(UpdateSchool)) body: z.infer<typeof UpdateSchool>,
  ) {
    return this.console.update(actor(who, req), id, body);
  }

  @PlatformOnly("super_admin", "onboarding")
  @Put("schools/:schoolId/status")
  setStatus(
    @PlatformUser() who: PlatformAccess,
    @Req() req: Request,
    @Param("schoolId") id: string,
    @Body(new ZodPipe(SetSchoolStatus)) body: z.infer<typeof SetSchoolStatus>,
  ) {
    return this.console.setStatus(actor(who, req), id, body);
  }

  /** Breach response: end every sign-in at the school now. Super admins only. */
  @PlatformOnly("super_admin")
  @Post("schools/:schoolId/sign-out-everyone")
  @HttpCode(200)
  signOutEveryone(
    @PlatformUser() who: PlatformAccess,
    @Req() req: Request,
    @Param("schoolId") id: string,
    @Body(new ZodPipe(SignOutEveryone)) body: z.infer<typeof SignOutEveryone>,
  ) {
    return this.console.signOutEveryone(actor(who, req), id, body);
  }

  @PlatformOnly("super_admin", "onboarding")
  @Put("schools/:schoolId/plan")
  setPlan(
    @PlatformUser() who: PlatformAccess,
    @Req() req: Request,
    @Param("schoolId") id: string,
    @Body(new ZodPipe(SetSchoolPlan)) body: z.infer<typeof SetSchoolPlan>,
  ) {
    return this.console.setPlan(actor(who, req), id, body.planId, body.modules);
  }

  @PlatformOnly()
  @Get("schools/:schoolId/visits")
  visits(@Param("schoolId") id: string, @Query(new ZodPipe(Cursor)) q: z.infer<typeof Cursor>) {
    return this.console.visits(id, q.cursor);
  }

  @PlatformOnly()
  @SchoolVisit("read")
  @Get("schools/:schoolId/admins")
  admins(@CurrentVisit() v: Visit) {
    return this.console.admins(v);
  }

  @PlatformOnly("super_admin", "onboarding")
  @SchoolVisit("write")
  @Post("schools/:schoolId/admins")
  addAdmin(
    @PlatformUser() who: PlatformAccess,
    @Req() req: Request,
    @CurrentVisit() v: Visit,
    @Body(new ZodPipe(FirstAdmin)) body: z.infer<typeof FirstAdmin>,
  ) {
    return this.console.addAdmin(actor(who, req), v, body);
  }

  @PlatformOnly("super_admin", "onboarding")
  @SchoolVisit("write")
  @Post("schools/:schoolId/admins/:membershipId/reset-password")
  @HttpCode(200)
  resetAdmin(@PlatformUser() who: PlatformAccess, @Req() req: Request, @CurrentVisit() v: Visit, @Param("membershipId") membershipId: string) {
    return this.console.resetAdmin(actor(who, req), v, membershipId);
  }

  @PlatformOnly()
  @SchoolVisit("read")
  @Get("schools/:schoolId/people")
  findPeople(@CurrentVisit() v: Visit, @Query(new ZodPipe(PersonLookup)) q: z.infer<typeof PersonLookup>) {
    return this.console.findPeople(v, q.q);
  }

  @PlatformOnly("super_admin", "onboarding")
  @SchoolVisit("write")
  @Post("schools/:schoolId/people/:membershipId/reset-password")
  @HttpCode(200)
  resetPerson(@PlatformUser() who: PlatformAccess, @Req() req: Request, @CurrentVisit() v: Visit, @Param("membershipId") membershipId: string) {
    return this.console.resetPerson(actor(who, req), v, membershipId);
  }

  @PlatformOnly()
  @SchoolVisit("read")
  @Get("schools/:schoolId/support")
  support(@CurrentVisit() v: Visit) {
    return this.console.support(v);
  }

  /* the logo: a signed upload straight to the file store, then confirm */

  @PlatformOnly("super_admin", "onboarding")
  @Post("schools/:schoolId/logo/upload")
  @HttpCode(200)
  logoUpload(@Param("schoolId") id: string, @Body(new ZodPipe(LogoUpload)) body: z.infer<typeof LogoUpload>) {
    return this.console.logoUpload(id, body);
  }

  @PlatformOnly("super_admin", "onboarding")
  @Put("schools/:schoolId/logo")
  setLogo(
    @PlatformUser() who: PlatformAccess,
    @Req() req: Request,
    @Param("schoolId") id: string,
    @Body(new ZodPipe(LogoConfirm)) body: z.infer<typeof LogoConfirm>,
  ) {
    return this.console.setLogo(actor(who, req), id, body);
  }

  @PlatformOnly("super_admin", "onboarding")
  @Delete("schools/:schoolId/logo")
  removeLogo(@PlatformUser() who: PlatformAccess, @Req() req: Request, @Param("schoolId") id: string) {
    return this.console.removeLogo(actor(who, req), id);
  }

  /* export the school's data: super admins, with a reason the school sees */

  @PlatformOnly("super_admin")
  @Get("schools/:schoolId/exports")
  exports(@Param("schoolId") id: string) {
    return this.exporter.list(id);
  }

  @PlatformOnly("super_admin")
  @SchoolVisit("read")
  @Post("schools/:schoolId/exports")
  requestExport(@PlatformUser() who: PlatformAccess, @Req() req: Request, @CurrentVisit() v: Visit) {
    return this.exporter.request(actor(who, req), v);
  }

  @PlatformOnly("super_admin")
  @SchoolVisit("read")
  @Get("schools/:schoolId/exports/:exportId/download")
  downloadExport(@CurrentVisit() v: Visit, @Param("exportId") exportId: string) {
    return this.exporter.download(v, exportId);
  }
}

/**
 * Before anyone signs in: the school an admin panel address belongs to (for
 * its name and logo on the sign-in screen) and the school's logo itself.
 */
@Public()
@Controller("public/schools")
export class PublicSchoolsController {
  constructor(private readonly console: ConsoleService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get("by-host")
  async byHost(@Query(new ZodPipe(z.object({ host: z.string().trim().min(3).max(253) }))) q: { host: string }) {
    const s = await this.console.schoolForHost(q.host);
    if (!s) throw Errors.notFound("School");
    return s;
  }

  @SkipThrottle()
  @Get(":schoolId/logo")
  @Redirect()
  @Header("Cache-Control", "public, max-age=300")
  @Header("Cross-Origin-Resource-Policy", "cross-origin")
  async logo(@Param("schoolId") id: string) {
    const url = await this.console.logoLink(id);
    if (!url) throw Errors.notFound("Logo");
    return { url, statusCode: 302 };
  }
}

/** What a school can buy: modules and limits. Super admins change them. */
@Controller("platform/plans")
export class ConsolePlansController {
  constructor(private readonly console: ConsoleService) {}

  @PlatformOnly()
  @Get()
  list() {
    return this.console.plans();
  }

  @PlatformOnly("super_admin")
  @Post()
  create(@Body(new ZodPipe(PlanInput)) body: z.infer<typeof PlanInput>) {
    return this.console.createPlan(body);
  }

  @PlatformOnly("super_admin")
  @Patch(":id")
  update(@Param("id") id: string, @Body(new ZodPipe(UpdatePlan)) body: z.infer<typeof UpdatePlan>) {
    return this.console.updatePlan(id, body);
  }
}

/** The console team: super admins only. */
@Controller("platform/team")
export class ConsoleTeamController {
  constructor(private readonly team: TeamService) {}

  @PlatformOnly("super_admin")
  @Get()
  list(@PlatformUser() who: PlatformAccess) {
    return this.team.list(who);
  }

  @PlatformOnly("super_admin")
  @Post()
  add(@PlatformUser() who: PlatformAccess, @Body(new ZodPipe(AddPlatformUser)) body: z.infer<typeof AddPlatformUser>) {
    return this.team.add(who, body);
  }

  @PlatformOnly("super_admin")
  @Patch(":id")
  update(@PlatformUser() who: PlatformAccess, @Param("id") id: string, @Body(new ZodPipe(UpdatePlatformUser)) body: z.infer<typeof UpdatePlatformUser>) {
    return this.team.update(who, id, body);
  }

  @PlatformOnly("super_admin")
  @Post(":id/reset")
  @HttpCode(200)
  reset(@PlatformUser() who: PlatformAccess, @Param("id") id: string) {
    return this.team.reset(who, id);
  }
}

const digest = (v: string) => createHash("sha256").update(v).digest();

/**
 * For the edge server on the same machine (infra/deploy/edge): the schools' own
 * domains, so it can issue their certificates as soon as one is set in the
 * console. It needs the EDGE_TOKEN header, answers 404 without it (or when
 * EDGE_TOKEN isn't set), and the edge Nginx never forwards /api/v2/internal.
 */
@Public()
@Controller("internal")
export class EdgeDomainsController {
  constructor(private readonly console: ConsoleService) {}

  @Get("custom-domains")
  async customDomains(@Headers("x-edge-token") token: string | undefined) {
    const want = env().EDGE_TOKEN;
    if (!want || !token || !timingSafeEqual(digest(token), digest(want))) throw Errors.notFound("Page");
    return { domains: await this.console.customDomains() };
  }
}

/** The school's side of Lock 1: every platform visit, with who and why. */
@Controller("audit")
export class PlatformVisitsController {
  constructor(
    private readonly console: ConsoleService,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Permission("audit.view")
  @Get("platform-visits")
  visits(@Member() who: SchoolAccess, @Query(new ZodPipe(Cursor)) q: z.infer<typeof Cursor>) {
    return this.db.school(who.schoolId, (tx) =>
      this.console.visitPage(<T>(sql: string, params: unknown[]) => tx.$queryRawUnsafe<T[]>(sql, ...params), who.schoolId, q.cursor, 30),
    );
  }
}

@Module({
  controllers: [
    ConsoleSchoolsController,
    ConsolePlansController,
    ConsoleTeamController,
    PlatformVisitsController,
    PublicSchoolsController,
    EdgeDomainsController,
  ],
  providers: [ConsoleService, TeamService, ExportService, SchoolVisitGuard],
})
export class ConsoleModule {}
