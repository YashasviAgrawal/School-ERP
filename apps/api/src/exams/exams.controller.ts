import { Body, Controller, Delete, Get, Module, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { DateSheetBody, ExamBody, GradingScaleBody, ReturnSheet, SaveMarks } from "@erp/contracts";
import { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission, SignedIn } from "../auth/decorators";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { NoticesModule } from "../notices/notices.controller";
import { ExamsService } from "./exams.service";

const MyQuery = z.object({ studentId: z.uuid().optional() });

/** Exams of the year, each class's date sheet, results and publishing them. */
@Controller("exams")
export class ExamsController {
  constructor(private readonly exams: ExamsService) {}

  @Permission("exams.manage", "marks.publish", "marks.verify")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.exams.list(schoolCtx(who, req));
  }

  @Permission("exams.manage")
  @Post()
  create(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(ExamBody)) body: z.output<typeof ExamBody>) {
    return this.exams.create(schoolCtx(who, req), body);
  }

  @Permission("exams.manage", "marks.publish", "marks.verify")
  @Get(":id")
  detail(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.exams.detail(schoolCtx(who, req), id);
  }

  @Permission("exams.manage")
  @Patch(":id")
  update(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(ExamBody)) body: z.output<typeof ExamBody>) {
    return this.exams.update(schoolCtx(who, req), id, body);
  }

  @Permission("exams.manage")
  @Delete(":id")
  remove(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.exams.remove(schoolCtx(who, req), id);
  }

  @Permission("exams.manage")
  @Put(":id/classes/:classId/papers")
  dateSheet(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Param("classId") classId: string,
    @Body(new ZodPipe(DateSheetBody)) body: z.output<typeof DateSheetBody>,
  ) {
    return this.exams.saveDateSheet(schoolCtx(who, req), id, classId, body);
  }

  @Permission("exams.manage")
  @Post(":id/datesheet/send")
  sendDateSheet(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.exams.sendDateSheet(schoolCtx(who, req), id);
  }

  @Permission("exams.manage", "marks.publish", "marks.verify")
  @Get(":id/classes/:classId/results")
  results(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("classId") classId: string) {
    return this.exams.results(schoolCtx(who, req), id, classId);
  }

  @Permission("marks.publish")
  @Post(":id/classes/:classId/publish")
  publish(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("classId") classId: string) {
    return this.exams.publish(schoolCtx(who, req), id, classId);
  }
}

/** The school's grading scale. */
@Controller("grading")
export class GradingController {
  constructor(private readonly exams: ExamsService) {}

  @Permission("exams.manage", "marks.publish", "marks.verify", "marks.enter")
  @Get()
  get(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.exams.scale(schoolCtx(who, req));
  }

  @Permission("exams.manage")
  @Put()
  save(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(GradingScaleBody)) body: z.output<typeof GradingScaleBody>) {
    return this.exams.saveScale(schoolCtx(who, req), body);
  }
}

/** Mark sheets: a teacher's list, entering and submitting, checking and sending back. */
@Controller("marks")
export class MarksController {
  constructor(private readonly exams: ExamsService) {}

  @Permission("marks.enter", "marks.verify")
  @Get("mine")
  mine(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.exams.mine(schoolCtx(who, req));
  }

  @Permission("marks.enter", "marks.verify", "marks.publish", "exams.manage")
  @Get("sheets/:id")
  sheet(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.exams.sheet(schoolCtx(who, req), id);
  }

  @Permission("marks.enter", "marks.edit_published")
  @Put("sheets/:id")
  save(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(SaveMarks)) body: z.output<typeof SaveMarks>) {
    return this.exams.saveMarks(schoolCtx(who, req), id, body);
  }

  @Permission("marks.verify")
  @Post("sheets/:id/check")
  check(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.exams.check(schoolCtx(who, req), id);
  }

  @Permission("marks.verify")
  @Post("sheets/:id/return")
  sendBack(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(ReturnSheet)) body: z.output<typeof ReturnSheet>) {
    return this.exams.sendBack(schoolCtx(who, req), id, body.note);
  }
}

/** The app: a child's exams, date sheets and results. */
@Controller("my/exams")
export class MyExamsController {
  constructor(private readonly exams: ExamsService) {}

  @SignedIn()
  @Get()
  mine(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(MyQuery)) q: z.infer<typeof MyQuery>) {
    return this.exams.myExams(schoolCtx(who, req), q.studentId);
  }
}

@Module({
  imports: [NoticesModule],
  controllers: [ExamsController, GradingController, MarksController, MyExamsController],
  providers: [ExamsService],
  exports: [ExamsService],
})
export class ExamsModule {}
