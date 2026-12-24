import { Body, Controller, Delete, Get, Module, Param, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { CoverDayQuery, MarkAway, RemoveAbsenceQuery, SaveCovers } from "@erp/contracts";
import type { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission } from "../auth/decorators";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { NoticesModule } from "../notices/notices.controller";
import { CoverService } from "./cover.service";

/** Cover for an absent teacher: who is away on a day, and who takes each of their periods. */
@Controller("cover")
export class CoverController {
  constructor(private readonly cover: CoverService) {}

  @Permission("timetable.substitute")
  @Get()
  day(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(CoverDayQuery)) q: z.output<typeof CoverDayQuery>) {
    return this.cover.view(schoolCtx(who, req), q.date);
  }

  @Permission("timetable.substitute")
  @Post("absences")
  markAway(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(MarkAway)) body: z.output<typeof MarkAway>) {
    return this.cover.markAway(schoolCtx(who, req), body);
  }

  @Permission("timetable.substitute")
  @Put("absences/:id")
  save(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(SaveCovers)) body: z.output<typeof SaveCovers>) {
    return this.cover.saveCovers(schoolCtx(who, req), id, body);
  }

  @Permission("timetable.substitute")
  @Delete("absences/:id")
  remove(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Query(new ZodPipe(RemoveAbsenceQuery)) q: z.output<typeof RemoveAbsenceQuery>,
  ) {
    return this.cover.remove(schoolCtx(who, req), id, q.tell);
  }
}

@Module({ imports: [NoticesModule], controllers: [CoverController], providers: [CoverService], exports: [CoverService] })
export class CoverModule {}
