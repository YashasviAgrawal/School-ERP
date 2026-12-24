import { Body, Controller, Delete, Get, Module, Param, Patch, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { CalendarEventBody, CalendarExportQuery, CalendarQuery, MyCalendarQuery, RemoveEventQuery } from "@erp/contracts";
import type { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission, SignedIn } from "../auth/decorators";
import { Exported, xlsxFile } from "../common/export-log";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { NoticesModule } from "../notices/notices.controller";
import { CalendarService } from "./calendar.service";

/** The school's calendar for staff, and the events and parent-teacher meetings the admin adds to it. */
@Controller("calendar")
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @Permission("calendar.view", "calendar.manage")
  @Get()
  view(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(CalendarQuery)) q: z.output<typeof CalendarQuery>) {
    return this.calendar.view(schoolCtx(who, req), q);
  }

  /** The whole academic year as an Excel sheet, for the school or one class. */
  @Permission("calendar.view", "calendar.manage")
  @Get("export")
  @Exported("calendar")
  async export(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(CalendarExportQuery)) q: z.output<typeof CalendarExportQuery>) {
    return xlsxFile(await this.calendar.export(schoolCtx(who, req), q));
  }

  @Permission("calendar.manage")
  @Post("events")
  create(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(CalendarEventBody)) body: z.output<typeof CalendarEventBody>) {
    return this.calendar.create(schoolCtx(who, req), body);
  }

  @Permission("calendar.manage")
  @Patch("events/:id")
  update(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(CalendarEventBody)) body: z.output<typeof CalendarEventBody>,
  ) {
    return this.calendar.update(schoolCtx(who, req), id, body);
  }

  @Permission("calendar.manage")
  @Delete("events/:id")
  remove(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Query(new ZodPipe(RemoveEventQuery)) q: z.output<typeof RemoveEventQuery>,
  ) {
    return this.calendar.remove(schoolCtx(who, req), id, q.notify);
  }
}

/** A child's calendar, for their parents and for the student. */
@Controller("my/calendar")
export class MyCalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @SignedIn()
  @Get()
  mine(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(MyCalendarQuery)) q: z.output<typeof MyCalendarQuery>) {
    return this.calendar.mine(schoolCtx(who, req), q);
  }
}

@Module({ imports: [NoticesModule], controllers: [CalendarController, MyCalendarController], providers: [CalendarService], exports: [CalendarService] })
export class CalendarModule {}
