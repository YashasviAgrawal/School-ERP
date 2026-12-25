import { Body, Controller, Delete, Get, Module, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import {
  BlueprintBody,
  DIFFICULTIES,
  DateSheetBody,
  ExamBody,
  GenerateBody,
  GradingScaleBody,
  QUESTION_TYPES,
  QuestionBody,
  ReturnSheet,
  SaveMarks,
} from "@erp/contracts";
import { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission, SignedIn } from "../auth/decorators";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { NoticesModule } from "../notices/notices.controller";
import { ClassTestsController } from "./class-tests.controller";
import { ClassTestsService } from "./class-tests.service";
import { ExamsService } from "./exams.service";
import { PapersService } from "./papers.service";
import { ReportCardsService } from "./report-cards.service";
import { Exported, xlsxFile } from "../common/export-log";

const MyQuery = z.object({ studentId: z.uuid().optional(), year: z.uuid().optional() });
const QuestionQuery = z.object({
  classId: z.string().optional(),
  subjectId: z.string().optional(),
  chapterId: z.string().optional(),
  type: z.enum(QUESTION_TYPES).optional(),
  difficulty: z.enum(DIFFICULTIES).optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
const BlueprintQuery = z.object({ classId: z.string().optional(), subjectId: z.string().optional() });

/** Exams of the year, each class's date sheet, results and publishing them. */
@Controller("exams")
export class ExamsController {
  constructor(
    private readonly exams: ExamsService,
    private readonly cards: ReportCardsService,
  ) {}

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

  /** Exams, class first: every class with its exams (before ":id", which would take "classes" for an id). */
  @Permission("exams.manage", "marks.publish", "marks.verify")
  @Get("classes")
  classes(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.exams.classes(schoolCtx(who, req));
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

  @Permission("exams.manage", "marks.publish", "marks.verify")
  @Get(":id/classes/:classId/results/export")
  @Exported("class_results")
  async exportResults(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("classId") classId: string) {
    return xlsxFile(await this.exams.exportResults(schoolCtx(who, req), id, classId));
  }

  @Permission("marks.publish")
  @Post(":id/classes/:classId/publish")
  publish(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("classId") classId: string) {
    return this.exams.publish(schoolCtx(who, req), id, classId);
  }

  @Permission("reportcards.view", "reportcards.publish")
  @Get(":id/classes/:classId/report-cards")
  reportCards(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("classId") classId: string) {
    return this.cards.list(schoolCtx(who, req), id, classId);
  }

  @Permission("reportcards.publish")
  @Post(":id/classes/:classId/report-cards")
  remakeCards(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("classId") classId: string) {
    return this.cards.remake(schoolCtx(who, req), id, classId);
  }
}

/** A report card's PDF. */
@Controller("report-cards")
export class ReportCardsController {
  constructor(private readonly cards: ReportCardsService) {}

  @Permission("reportcards.view", "reportcards.publish")
  @Get(":id/file")
  file(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.cards.staffLink(schoolCtx(who, req), id);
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

  /** A class test's marks, where the school has the office release them. */
  @Permission("marks.publish")
  @Post("sheets/:id/publish")
  publish(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.exams.publishSheet(schoolCtx(who, req), id);
  }

  @Permission("marks.verify", "marks.publish")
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
    return this.exams.myExams(schoolCtx(who, req), q.studentId, q.year);
  }
}

/** The app: a child's report card. */
@Controller("my/report-cards")
export class MyReportCardsController {
  constructor(private readonly cards: ReportCardsService) {}

  @SignedIn()
  @Get(":id")
  file(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.cards.familyLink(schoolCtx(who, req), id);
  }
}

/** The question bank. */
@Controller("questions")
export class QuestionsController {
  constructor(private readonly papers: PapersService) {}

  @Permission("papers.manage")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(QuestionQuery)) q: z.infer<typeof QuestionQuery>) {
    return this.papers.listQuestions(schoolCtx(who, req), q);
  }

  @Permission("papers.manage")
  @Post()
  create(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(QuestionBody)) body: z.output<typeof QuestionBody>) {
    return this.papers.createQuestion(schoolCtx(who, req), body);
  }

  @Permission("papers.manage")
  @Patch(":id")
  update(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(QuestionBody)) body: z.output<typeof QuestionBody>) {
    return this.papers.updateQuestion(schoolCtx(who, req), id, body);
  }

  @Permission("papers.manage")
  @Delete(":id")
  remove(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.papers.removeQuestion(schoolCtx(who, req), id);
  }
}

/** Blueprints and the papers drawn from them. */
@Controller("papers")
export class PapersController {
  constructor(private readonly papers: PapersService) {}

  @Permission("papers.manage")
  @Get("subjects")
  subjects(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.papers.subjects(schoolCtx(who, req));
  }

  @Permission("papers.manage")
  @Get("blueprints")
  blueprints(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(BlueprintQuery)) q: z.infer<typeof BlueprintQuery>) {
    return this.papers.listBlueprints(schoolCtx(who, req), q);
  }

  @Permission("papers.manage")
  @Post("blueprints")
  createBlueprint(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(BlueprintBody)) body: z.output<typeof BlueprintBody>) {
    return this.papers.createBlueprint(schoolCtx(who, req), body);
  }

  @Permission("papers.manage")
  @Get("blueprints/:id")
  blueprint(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.papers.getBlueprint(schoolCtx(who, req), id);
  }

  @Permission("papers.manage")
  @Put("blueprints/:id")
  updateBlueprint(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(BlueprintBody)) body: z.output<typeof BlueprintBody>,
  ) {
    return this.papers.updateBlueprint(schoolCtx(who, req), id, body);
  }

  @Permission("papers.manage")
  @Delete("blueprints/:id")
  removeBlueprint(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.papers.removeBlueprint(schoolCtx(who, req), id);
  }

  @Permission("papers.manage")
  @Post("blueprints/:id/generate")
  generate(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(GenerateBody)) body: z.output<typeof GenerateBody>) {
    return this.papers.generate(schoolCtx(who, req), id, body);
  }

  @Permission("papers.manage")
  @Get(":id")
  paper(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.papers.getPaper(schoolCtx(who, req), id);
  }

  @Permission("papers.manage")
  @Get(":id/files")
  files(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.papers.links(schoolCtx(who, req), id);
  }

  @Permission("papers.manage")
  @Post(":id/remake")
  remake(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.papers.remake(schoolCtx(who, req), id);
  }

  @Permission("papers.manage")
  @Delete(":id")
  remove(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.papers.removePaper(schoolCtx(who, req), id);
  }
}

@Module({
  imports: [NoticesModule],
  controllers: [
    ExamsController,
    GradingController,
    MarksController,
    MyExamsController,
    ReportCardsController,
    MyReportCardsController,
    QuestionsController,
    PapersController,
    ClassTestsController,
  ],
  providers: [ExamsService, ReportCardsService, PapersService, ClassTestsService],
  exports: [ExamsService],
})
export class ExamsModule {}
