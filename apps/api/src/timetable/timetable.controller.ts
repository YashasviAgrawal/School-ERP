import { Body, Controller, Delete, Get, Module, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { CopyDay, SaveBellSchedule, SaveHoliday, SetSlot } from "@erp/contracts";
import { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission, SignedIn } from "../auth/decorators";
import { ZodPipe } from "../common/zod.pipe";
import { schoolCtx } from "../common/school-ctx";
import { TimetableService } from "./timetable.service";

const SessionQuery = z.object({ sessionId: z.uuid().optional() });
const StudentQuery = z.object({ studentId: z.uuid().optional() });

/**
 * Wings and bell timings, each section's week and each teacher's week.
 * Anyone who may see timetables reads them; building them needs "Build the
 * timetable and the holiday list".
 */
@Controller("timetable")
export class TimetableController {
  constructor(private readonly timetable: TimetableService) {}

  @Permission("timetable.view", "timetable.manage")
  @Get("bells")
  bells(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(SessionQuery)) q: z.infer<typeof SessionQuery>) {
    return this.timetable.bells(schoolCtx(who, req), q.sessionId);
  }

  @Permission("timetable.manage")
  @Post("bells")
  createBells(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(SaveBellSchedule)) body: SaveBellSchedule) {
    return this.timetable.createBells(schoolCtx(who, req), body);
  }

  @Permission("timetable.manage")
  @Put("bells/:id")
  updateBells(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(SaveBellSchedule)) body: SaveBellSchedule) {
    return this.timetable.updateBells(schoolCtx(who, req), id, body);
  }

  @Permission("timetable.manage")
  @Delete("bells/:id")
  deleteBells(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.timetable.deleteBells(schoolCtx(who, req), id);
  }

  @Permission("timetable.view", "timetable.manage")
  @Get("sections/:id")
  section(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.timetable.section(schoolCtx(who, req), id);
  }

  @Permission("timetable.manage")
  @Put("sections/:id/slots")
  setSlot(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(SetSlot)) body: SetSlot) {
    return this.timetable.setSlot(schoolCtx(who, req), id, body);
  }

  @Permission("timetable.manage")
  @Post("sections/:id/copy-day")
  copyDay(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(CopyDay)) body: CopyDay) {
    return this.timetable.copyDay(schoolCtx(who, req), id, body);
  }

  @Permission("timetable.view", "timetable.manage")
  @Get("teachers")
  teachers(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.timetable.teachers(schoolCtx(who, req));
  }

  @Permission("timetable.view", "timetable.manage")
  @Get("teachers/:id")
  teacher(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.timetable.teacherWeek(schoolCtx(who, req), id);
  }

  @Permission("timetable.manage")
  @Get("clashes")
  clashes(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.timetable.clashes(schoolCtx(who, req));
  }
}

/** The app's timetable: a teacher's own week, or a student's (or a parent's child's) section. */
@Controller("my/timetable")
export class MyTimetableController {
  constructor(private readonly timetable: TimetableService) {}

  @SignedIn()
  @Get()
  mine(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(StudentQuery)) q: z.infer<typeof StudentQuery>) {
    return this.timetable.mine(schoolCtx(who, req), q.studentId);
  }
}

/** The year's holidays: everyone in the school can read them; the timetable builders change them. */
@Controller("calendar/holidays")
export class HolidaysController {
  constructor(private readonly timetable: TimetableService) {}

  @SignedIn()
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(SessionQuery)) q: z.infer<typeof SessionQuery>) {
    return this.timetable.holidays(schoolCtx(who, req), q.sessionId);
  }

  @Permission("timetable.manage")
  @Post()
  create(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(SaveHoliday)) body: SaveHoliday) {
    return this.timetable.createHoliday(schoolCtx(who, req), body);
  }

  @Permission("timetable.manage")
  @Patch(":id")
  update(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(SaveHoliday)) body: SaveHoliday) {
    return this.timetable.updateHoliday(schoolCtx(who, req), id, body);
  }

  @Permission("timetable.manage")
  @Delete(":id")
  remove(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.timetable.deleteHoliday(schoolCtx(who, req), id);
  }
}

@Module({ controllers: [TimetableController, MyTimetableController, HolidaysController], providers: [TimetableService], exports: [TimetableService] })
export class TimetableModule {}
