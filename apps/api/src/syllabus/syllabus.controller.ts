import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import {
  AdoptTemplate,
  DiarySettings,
  HomeworkBody,
  HomeworkQuery,
  MarkDiarySeen,
  LessonDayQuery,
  LessonFormQuery,
  SaveLesson,
  SaveSyllabus,
  TemplateQuery,
} from "@erp/contracts";
import { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission, SignedIn } from "../auth/decorators";
import { Exported, xlsxFile } from "../common/export-log";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { NoticesModule } from "../notices/notices.controller";
import { LessonsService } from "./lessons.service";
import { SyllabusService } from "./syllabus.service";

const OverviewQuery = z.object({ classId: z.uuid().optional() });
const MyQuery = z.object({ studentId: z.uuid().optional() });
const DayQuery = z.object({ date: z.iso.date().optional() });

/**
 * Each class's syllabus per subject and the pacing board. Teachers see their
 * own sections' progress; "Plan the syllabus" adopts templates and edits.
 */
@Controller("syllabus")
export class SyllabusController {
  constructor(private readonly syllabus: SyllabusService) {}

  @Permission("syllabus.view", "syllabus.manage", "homework.monitor")
  @Get()
  overview(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(OverviewQuery)) q: z.infer<typeof OverviewQuery>) {
    return this.syllabus.overview(schoolCtx(who, req), q.classId);
  }

  @Permission("syllabus.manage")
  @Get("templates")
  templates(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(TemplateQuery)) q: z.infer<typeof TemplateQuery>) {
    return this.syllabus.templates(schoolCtx(who, req), q);
  }

  @Permission("syllabus.manage")
  @Get("templates/:id")
  template(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Query(new ZodPipe(TemplateQuery)) q: z.infer<typeof TemplateQuery>) {
    return this.syllabus.template(schoolCtx(who, req), id, q);
  }

  @Permission("syllabus.view", "syllabus.manage", "homework.monitor")
  @Get("classes/:classId/subjects/:subjectId")
  detail(@Member() who: SchoolAccess, @Req() req: Request, @Param("classId") classId: string, @Param("subjectId") subjectId: string) {
    return this.syllabus.detail(schoolCtx(who, req), classId, subjectId);
  }

  @Permission("syllabus.manage")
  @Put("classes/:classId/subjects/:subjectId")
  save(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("classId") classId: string,
    @Param("subjectId") subjectId: string,
    @Body(new ZodPipe(SaveSyllabus)) body: z.output<typeof SaveSyllabus>,
  ) {
    return this.syllabus.save(schoolCtx(who, req), classId, subjectId, body);
  }

  @Permission("syllabus.manage")
  @Post("classes/:classId/subjects/:subjectId/adopt")
  adopt(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("classId") classId: string,
    @Param("subjectId") subjectId: string,
    @Body(new ZodPipe(AdoptTemplate)) body: z.output<typeof AdoptTemplate>,
  ) {
    return this.syllabus.adopt(schoolCtx(who, req), classId, subjectId, body.templateId);
  }

  @Permission("syllabus.manage")
  @Delete("classes/:classId/subjects/:subjectId")
  remove(@Member() who: SchoolAccess, @Req() req: Request, @Param("classId") classId: string, @Param("subjectId") subjectId: string) {
    return this.syllabus.remove(schoolCtx(who, req), classId, subjectId);
  }
}

/** The daily log: a teacher's day, logging a period, and the principal's review. */
@Controller("daily-log")
export class DailyLogController {
  constructor(private readonly lessons: LessonsService) {}

  @Permission("homework.post")
  @Get("mine")
  mine(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(DayQuery)) q: z.infer<typeof DayQuery>) {
    return this.lessons.myDay(schoolCtx(who, req), q.date);
  }

  @Permission("homework.monitor")
  @Get("review")
  review(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(LessonDayQuery)) q: z.infer<typeof LessonDayQuery>) {
    return this.lessons.review(schoolCtx(who, req), q.date, q.sectionId);
  }

  @Permission("homework.post", "homework.monitor")
  @Get("form")
  form(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(LessonFormQuery)) q: z.infer<typeof LessonFormQuery>) {
    return this.lessons.form(schoolCtx(who, req), q);
  }

  @Permission("homework.post")
  @Post()
  create(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(SaveLesson)) body: z.output<typeof SaveLesson>) {
    return this.lessons.save(schoolCtx(who, req), body);
  }

  @Permission("homework.post")
  @Put(":id")
  update(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(SaveLesson)) body: z.output<typeof SaveLesson>) {
    return this.lessons.save(schoolCtx(who, req), body, id);
  }

  @Permission("homework.post")
  @Delete(":id")
  remove(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.lessons.removeLesson(schoolCtx(who, req), id);
  }
}

/** Homework set for a section, from a lesson or on its own. */
@Controller("homework")
export class HomeworkController {
  constructor(private readonly lessons: LessonsService) {}

  @Permission("homework.post", "homework.monitor")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(HomeworkQuery)) q: z.infer<typeof HomeworkQuery>) {
    return this.lessons.list(schoolCtx(who, req), q);
  }

  /** The diary as an Excel sheet: the same sections and days as the list. */
  @Permission("homework.post", "homework.monitor")
  @Get("export")
  @Exported("diary")
  async export(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(HomeworkQuery)) q: z.infer<typeof HomeworkQuery>) {
    return xlsxFile(await this.lessons.export(schoolCtx(who, req), q));
  }

  /** When families hear about the diary, and whether they tap Seen. */
  @Permission("homework.post", "homework.monitor", "settings.manage")
  @Get("settings")
  settings(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.lessons.diarySettings(schoolCtx(who, req));
  }

  @Permission("settings.manage")
  @Put("settings")
  setSettings(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(DiarySettings)) body: z.output<typeof DiarySettings>) {
    return this.lessons.setDiarySettings(schoolCtx(who, req), body);
  }

  @Permission("homework.post")
  @Post()
  create(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(HomeworkBody)) body: z.output<typeof HomeworkBody>) {
    return this.lessons.create(schoolCtx(who, req), body);
  }

  @Permission("homework.post")
  @Patch(":id")
  update(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(HomeworkBody)) body: z.output<typeof HomeworkBody>) {
    return this.lessons.update(schoolCtx(who, req), id, body);
  }

  @Permission("homework.post")
  @Delete(":id")
  remove(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.lessons.remove(schoolCtx(who, req), id);
  }
}

/** The app: a child's homework and what their class was taught. */
@Controller("my/homework")
export class MyHomeworkController {
  constructor(private readonly lessons: LessonsService) {}

  @SignedIn()
  @Get()
  mine(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(MyQuery)) q: z.infer<typeof MyQuery>) {
    return this.lessons.mine(schoolCtx(who, req), q.studentId);
  }

  /** "Seen" on a diary post, for one child, when the school asks for it. */
  @SignedIn()
  @Post(":id/seen")
  @HttpCode(200)
  seen(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(MarkDiarySeen)) body: z.output<typeof MarkDiarySeen>) {
    return this.lessons.markSeen(schoolCtx(who, req), id, body.studentId);
  }
}

@Module({
  imports: [NoticesModule],
  controllers: [SyllabusController, DailyLogController, HomeworkController, MyHomeworkController],
  providers: [SyllabusService, LessonsService],
})
export class SyllabusModule {}
