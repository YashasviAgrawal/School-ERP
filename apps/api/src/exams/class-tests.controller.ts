import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { ClassTestBody, ClassTestPatch, ClassTestQuery, TestSettings } from "@erp/contracts";
import type { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission } from "../auth/decorators";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { ClassTestsService } from "./class-tests.service";

/** Class tests: the list, setting a test, changing or removing it, and who releases their marks. */
@Controller("tests")
export class ClassTestsController {
  constructor(private readonly tests: ClassTestsService) {}

  @Permission("tests.manage", "marks.enter", "marks.verify", "marks.publish", "exams.manage")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(ClassTestQuery)) q: z.output<typeof ClassTestQuery>) {
    return this.tests.list(schoolCtx(who, req), q);
  }

  @Permission("tests.manage")
  @Get("targets")
  targets(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.tests.targets(schoolCtx(who, req));
  }

  @Permission("settings.manage", "exams.manage")
  @Put("settings")
  settings(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(TestSettings)) body: z.output<typeof TestSettings>) {
    return this.tests.saveSettings(schoolCtx(who, req), body);
  }

  @Permission("tests.manage")
  @Post()
  create(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(ClassTestBody)) body: z.output<typeof ClassTestBody>) {
    return this.tests.create(schoolCtx(who, req), body);
  }

  @Permission("tests.manage", "marks.enter", "marks.verify", "marks.publish", "exams.manage")
  @Get(":id")
  get(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.tests.get(schoolCtx(who, req), id);
  }

  @Permission("tests.manage")
  @Patch(":id")
  update(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(ClassTestPatch)) body: z.output<typeof ClassTestPatch>) {
    return this.tests.update(schoolCtx(who, req), id, body);
  }

  @Permission("tests.manage")
  @Delete(":id")
  remove(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.tests.remove(schoolCtx(who, req), id);
  }
}
