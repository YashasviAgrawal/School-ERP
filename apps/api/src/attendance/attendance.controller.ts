import { Body, Controller, Get, Module, Param, Put, Query, Req, StreamableFile } from "@nestjs/common";
import type { Request } from "express";
import { IsoDate, Month, SavePeriodRoll, SaveRegister } from "@erp/contracts";
import { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission, SignedIn } from "../auth/decorators";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { disposition } from "../files/store";
import { NoticesModule } from "../notices/notices.controller";
import { XLSX } from "../people/excel";
import { Errors } from "../common/errors";
import { AttendanceService } from "./attendance.service";
import { PeriodsService } from "./periods.service";

const DayQuery = z.object({ date: IsoDate.optional() });
const MonthQuery = z.object({ month: Month });
const MyQuery = z.object({ studentId: z.uuid().optional(), month: Month.optional(), year: z.uuid().optional() });
/** A period number in the path: 1, 2, 3… */
const periodNo = (no: string) => {
  const n = Number(no);
  if (!/^\d{1,2}$/.test(no) || n < 1) throw Errors.notFound("Period");
  return n;
};

/**
 * Registers, the school's day and monthly reports. Class teachers see and
 * mark their own sections; "every class" grants see the whole school.
 */
@Controller("attendance")
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly periods: PeriodsService,
  ) {}

  @Permission("attendance.view", "attendance.mark", "attendance.edit_past")
  @Get("today")
  today(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(DayQuery)) q: z.infer<typeof DayQuery>) {
    return this.attendance.today(schoolCtx(who, req), q.date);
  }

  /** The school's month, section by section, and the students short (the design's attendance "Reports"). */
  @Permission("attendance.view", "attendance.mark", "attendance.edit_past")
  @Get("report")
  report(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(MonthQuery)) q: z.infer<typeof MonthQuery>) {
    return this.attendance.monthReport(schoolCtx(who, req), q.month);
  }

  @Permission("attendance.view", "attendance.mark", "attendance.edit_past")
  @Get("report/export")
  async exportReport(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(MonthQuery)) q: z.infer<typeof MonthQuery>) {
    const f = await this.attendance.exportReport(schoolCtx(who, req), q.month);
    return new StreamableFile(f.data, { type: XLSX, disposition: disposition(f.fileName), length: f.data.length });
  }

  @Permission("attendance.view", "attendance.mark", "attendance.edit_past")
  @Get("sections/:id/month")
  month(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Query(new ZodPipe(MonthQuery)) q: z.infer<typeof MonthQuery>) {
    return this.attendance.month(schoolCtx(who, req), id, q.month);
  }

  @Permission("attendance.view", "attendance.mark", "attendance.edit_past")
  @Get("sections/:id/month/export")
  async exportMonth(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Query(new ZodPipe(MonthQuery)) q: z.infer<typeof MonthQuery>) {
    const f = await this.attendance.exportMonth(schoolCtx(who, req), id, q.month);
    return new StreamableFile(f.data, { type: XLSX, disposition: disposition(f.fileName), length: f.data.length });
  }

  @Permission("attendance.view", "attendance.mark", "attendance.edit_past")
  @Get("sections/:id/:date")
  register(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("date") date: string) {
    return this.attendance.register(schoolCtx(who, req), id, date);
  }

  @Permission("attendance.mark", "attendance.edit_past")
  @Put("sections/:id/:date")
  save(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Param("date") date: string,
    @Body(new ZodPipe(SaveRegister)) body: z.output<typeof SaveRegister>,
  ) {
    return this.attendance.save(schoolCtx(who, req), id, date, body);
  }

  /** A class that takes attendance every period: the section's day, period by period. */
  @Permission("attendance.view", "attendance.mark", "attendance.edit_past")
  @Get("sections/:id/:date/periods")
  sectionPeriods(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("date") date: string) {
    return this.periods.day(schoolCtx(who, req), id, date);
  }

  @Permission("attendance.view", "attendance.mark", "attendance.edit_past")
  @Get("sections/:id/:date/periods/:no")
  roll(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("date") date: string, @Param("no") no: string) {
    return this.periods.roll(schoolCtx(who, req), id, date, periodNo(no));
  }

  @Permission("attendance.mark", "attendance.edit_past")
  @Put("sections/:id/:date/periods/:no")
  saveRoll(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Param("date") date: string,
    @Param("no") no: string,
    @Body(new ZodPipe(SavePeriodRoll)) body: z.output<typeof SavePeriodRoll>,
  ) {
    return this.periods.save(schoolCtx(who, req), id, date, periodNo(no), body);
  }
}

/** The app's attendance calendar: a student's own, or a parent's child's. */
@Controller("my/attendance")
export class MyAttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @SignedIn()
  @Get()
  mine(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(MyQuery)) q: z.infer<typeof MyQuery>) {
    return this.attendance.mine(schoolCtx(who, req), q.studentId, q.month, q.year);
  }
}

@Module({
  imports: [NoticesModule],
  controllers: [AttendanceController, MyAttendanceController],
  providers: [AttendanceService, PeriodsService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
