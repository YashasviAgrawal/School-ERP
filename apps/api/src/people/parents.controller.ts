import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req, StreamableFile } from "@nestjs/common";
import type { Request } from "express";
import { ChangeParentNumber, ParentExportQuery, ParentNumberCode, ParentQuery, UpdateLeaverSettings } from "@erp/contracts";
import type { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission } from "../auth/decorators";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { disposition } from "../files/store";
import { XLSX } from "./excel";
import { LeaversService } from "./leavers.service";
import { ParentsService } from "./parents.service";

/** Students > Parents. Seeing them needs "See parents' phone numbers"; changing a number, signing someone out or how long leavers' parents keep access, "Admit and edit students". */
@Controller("parents")
export class ParentsController {
  constructor(
    private readonly parents: ParentsService,
    private readonly leavers: LeaversService,
  ) {}

  // before ":userId", which would take "leavers" for an id
  @Permission("guardians.view")
  @Get("leavers")
  leaverSettings(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.leavers.settings(schoolCtx(who, req));
  }

  @Permission("students.manage")
  @Put("leavers")
  updateLeavers(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(UpdateLeaverSettings)) body: z.output<typeof UpdateLeaverSettings>) {
    return this.leavers.update(schoolCtx(who, req), body.days);
  }

  @Permission("guardians.view")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(ParentQuery)) q: z.output<typeof ParentQuery>) {
    return this.parents.list(schoolCtx(who, req), q);
  }

  /** The list as an Excel sheet, with the same search and filter. Before ":userId". */
  @Permission("guardians.view")
  @Get("export")
  async export(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(ParentExportQuery)) q: z.output<typeof ParentExportQuery>) {
    const f = await this.parents.export(schoolCtx(who, req), q);
    return new StreamableFile(f.data, { type: XLSX, disposition: disposition(f.fileName), length: f.data.length });
  }

  @Permission("guardians.view")
  @Get(":userId")
  detail(@Member() who: SchoolAccess, @Req() req: Request, @Param("userId") userId: string) {
    return this.parents.detail(schoolCtx(who, req), userId);
  }

  @Permission("students.manage")
  @Post(":userId/number-code")
  @HttpCode(200)
  numberCode(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("userId") userId: string,
    @Body(new ZodPipe(ParentNumberCode)) body: z.output<typeof ParentNumberCode>,
  ) {
    return this.parents.numberCode(schoolCtx(who, req), userId, body.phone);
  }

  @Permission("students.manage")
  @Put(":userId/phone")
  changeNumber(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("userId") userId: string,
    @Body(new ZodPipe(ChangeParentNumber)) body: z.output<typeof ChangeParentNumber>,
  ) {
    return this.parents.changeNumber(schoolCtx(who, req), userId, body);
  }

  @Permission("students.manage")
  @Post(":userId/sign-out")
  @HttpCode(200)
  signOut(@Member() who: SchoolAccess, @Req() req: Request, @Param("userId") userId: string) {
    return this.parents.signOut(schoolCtx(who, req), userId);
  }
}
