import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { AddMember, AuditExportQuery, AuditQuery, CreateRole, RoleGrants, TeamQuery, UpdateSignInSettings, UpdateMember, UpdateRole } from "@erp/contracts";
import { ZodPipe } from "../common/zod.pipe";
import { Exported, xlsxFile } from "../common/export-log";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission } from "../auth/decorators";
import { type Ctx, RolesService } from "./roles.service";

function ctx(who: SchoolAccess, req: Request): Ctx {
  const id = (req as { id?: unknown }).id;
  return { who, ip: req.ip ?? null, requestId: typeof id === "string" ? id : null };
}

/** Roles and their permissions (the added feature): School admin by default. */
@Controller("roles")
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Permission("roles.manage")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.roles.list(ctx(who, req));
  }

  @Permission("roles.manage")
  @Post()
  create(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(CreateRole)) body: CreateRole) {
    return this.roles.create(ctx(who, req), body);
  }

  @Permission("roles.manage")
  @Get(":id")
  get(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.roles.get(ctx(who, req), id);
  }

  @Permission("roles.manage")
  @Patch(":id")
  update(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(UpdateRole)) body: UpdateRole) {
    return this.roles.update(ctx(who, req), id, body);
  }

  @Permission("roles.manage")
  @Put(":id/permissions")
  setGrants(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(RoleGrants)) body: RoleGrants) {
    return this.roles.setGrants(ctx(who, req), id, body.grants);
  }

  @Permission("roles.manage")
  @Delete(":id")
  @HttpCode(204)
  async remove(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    await this.roles.remove(ctx(who, req), id);
  }
}

/** Who has access to the school and with which role. */
@Controller("team")
export class TeamController {
  constructor(private readonly roles: RolesService) {}

  @Permission("roles.manage")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(TeamQuery)) q: { audience: "staff" | "student" | "parent"; q?: string; roleId?: string }) {
    return this.roles.team(ctx(who, req), q);
  }

  /** How long the admin panel waits, without use, before signing staff out. */
  @Permission("roles.manage")
  @Get("sign-in-settings")
  signInSettings(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.roles.signInSettings(ctx(who, req));
  }

  @Permission("roles.manage")
  @Put("sign-in-settings")
  setSignInSettings(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(UpdateSignInSettings)) body: UpdateSignInSettings) {
    return this.roles.setSignInSettings(ctx(who, req), body);
  }

  @Permission("roles.manage")
  @Post()
  add(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(AddMember)) body: { name: string; email?: string; phone?: string; roleId: string; password?: string }) {
    return this.roles.addMember(ctx(who, req), body);
  }

  @Permission("roles.manage")
  @Patch(":id")
  update(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(UpdateMember)) body: UpdateMember) {
    return this.roles.updateMember(ctx(who, req), id, body);
  }

  @Permission("roles.manage")
  @Post(":id/password")
  @HttpCode(200)
  setPassword(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.roles.setMemberPassword(ctx(who, req), id);
  }

  @Permission("roles.manage")
  @Post(":id/sign-out")
  @HttpCode(204)
  async signOut(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    await this.roles.signOutMember(ctx(who, req), id);
  }
}

/** The school's audit log: every sensitive change with its before and after. */
@Controller("audit")
export class AuditController {
  constructor(private readonly roles: RolesService) {}

  @Permission("audit.view")
  @Get()
  list(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Query(new ZodPipe(AuditQuery)) q: { q?: string; entity?: string; action?: string; actorId?: string; from?: string; to?: string; cursor?: string; limit: number },
  ) {
    return this.roles.audit(ctx(who, req), q);
  }

  /** The log as an Excel sheet with the page's filters, newest first (up to 5,000 entries); the download is itself logged. */
  @Permission("audit.view")
  @Get("export")
  @Exported("audit")
  async export(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(AuditExportQuery)) q: { q?: string; entity?: string; action?: string; actorId?: string; from?: string; to?: string }) {
    return xlsxFile(await this.roles.auditExport(ctx(who, req), q));
  }
}

@Module({ controllers: [RolesController, TeamController, AuditController], providers: [RolesService] })
export class RolesModule {}
