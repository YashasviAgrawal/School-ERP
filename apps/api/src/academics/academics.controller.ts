import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import {
  CreateClass,
  CreateSection,
  CreateSession,
  CreateSubject,
  PrepareRollover,
  QuickSetup,
  ReorderClasses,
  RolloverMoves,
  SetClassSubjects,
  SetTeacher,
  UpdateClass,
  UpdateSection,
  UpdateSubject,
  UndoRolloverMoves,
} from "@erp/contracts";
import { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission, SignedIn } from "../auth/decorators";
import { ZodPipe } from "../common/zod.pipe";
import { schoolCtx } from "../common/school-ctx";
import { AcademicsService } from "./academics.service";
import { RolloverService } from "./rollover.service";

const SessionQuery = z.object({ sessionId: z.uuid().optional() });

/**
 * Years, classes, sections, subjects and who teaches where. Reading the
 * structure is open to staff who work with classes; changing it needs
 * "Set up classes, sections and subjects", and teachers need "Assign class
 * and subject teachers".
 */
@Controller("academics")
export class AcademicsController {
  constructor(private readonly academics: AcademicsService) {}

  @Permission("academics.manage", "assignments.manage", "students.view", "session.rollover")
  @Get("sessions")
  sessions(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.academics.sessions(schoolCtx(who, req));
  }

  @Permission("session.rollover")
  @Post("sessions")
  createSession(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(CreateSession)) body: CreateSession) {
    return this.academics.createSession(schoolCtx(who, req), body);
  }

  @Permission("academics.manage", "assignments.manage", "students.view", "session.rollover")
  @Get("structure")
  structure(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(SessionQuery)) q: z.infer<typeof SessionQuery>) {
    return this.academics.structure(schoolCtx(who, req), q.sessionId);
  }

  @Permission("academics.manage")
  @Post("quick-setup")
  quickSetup(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(QuickSetup)) body: z.output<typeof QuickSetup>) {
    return this.academics.quickSetup(schoolCtx(who, req), body);
  }

  @Permission("academics.manage")
  @Post("classes")
  createClass(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(CreateClass)) body: z.output<typeof CreateClass>) {
    return this.academics.createClass(schoolCtx(who, req), body);
  }

  @Permission("academics.manage")
  @Put("classes/order")
  reorder(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(ReorderClasses)) body: ReorderClasses) {
    return this.academics.reorderClasses(schoolCtx(who, req), body.classIds);
  }

  @Permission("academics.manage")
  @Patch("classes/:id")
  updateClass(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(UpdateClass)) body: UpdateClass) {
    return this.academics.updateClass(schoolCtx(who, req), id, body);
  }

  @Permission("academics.manage")
  @Delete("classes/:id")
  @HttpCode(204)
  async deleteClass(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    await this.academics.deleteClass(schoolCtx(who, req), id);
  }

  @Permission("academics.manage")
  @Put("classes/:id/subjects")
  setSubjects(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(SetClassSubjects)) body: SetClassSubjects) {
    return this.academics.setClassSubjects(schoolCtx(who, req), id, body);
  }

  @Permission("academics.manage")
  @Post("classes/:id/sections")
  createSection(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(CreateSection)) body: z.output<typeof CreateSection>,
  ) {
    return this.academics.createSection(schoolCtx(who, req), id, body);
  }

  @Permission("academics.manage")
  @Patch("sections/:id")
  updateSection(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(UpdateSection)) body: z.output<typeof UpdateSection>,
  ) {
    return this.academics.updateSection(schoolCtx(who, req), id, body);
  }

  @Permission("academics.manage")
  @Delete("sections/:id")
  @HttpCode(204)
  async deleteSection(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    await this.academics.deleteSection(schoolCtx(who, req), id);
  }

  @Permission("academics.manage")
  @Post("subjects")
  createSubject(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(CreateSubject)) body: z.output<typeof CreateSubject>) {
    return this.academics.createSubject(schoolCtx(who, req), body);
  }

  @Permission("academics.manage")
  @Patch("subjects/:id")
  updateSubject(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(UpdateSubject)) body: UpdateSubject) {
    return this.academics.updateSubject(schoolCtx(who, req), id, body);
  }

  @Permission("academics.manage")
  @Delete("subjects/:id")
  @HttpCode(204)
  async deleteSubject(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    await this.academics.deleteSubject(schoolCtx(who, req), id);
  }

  @Permission("assignments.manage")
  @Get("teachers")
  teachers(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(SessionQuery)) q: z.infer<typeof SessionQuery>) {
    return this.academics.teachers(schoolCtx(who, req), q.sessionId);
  }

  @Permission("assignments.manage")
  @Put("sections/:id/class-teacher")
  setClassTeacher(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(SetTeacher)) body: SetTeacher) {
    return this.academics.setClassTeacher(schoolCtx(who, req), id, body.membershipId);
  }

  @Permission("assignments.manage")
  @Put("sections/:id/subjects/:subjectId/teacher")
  setSubjectTeacher(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Param("subjectId") subjectId: string,
    @Body(new ZodPipe(SetTeacher)) body: SetTeacher,
  ) {
    return this.academics.setSubjectTeacher(schoolCtx(who, req), id, subjectId, body.membershipId);
  }

  /** The signed-in staff member's own classes this year. */
  @SignedIn("staff")
  @Get("my-classes")
  myClasses(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.academics.myClasses(schoolCtx(who, req));
  }
}

/** The end of the year (Close the year and promote students): set up next year, decide for every student, close. */
@Controller("academics/rollover")
export class RolloverController {
  constructor(private readonly rollover: RolloverService) {}

  @Permission("session.rollover")
  @Get()
  plan(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.rollover.plan(schoolCtx(who, req));
  }

  @Permission("session.rollover")
  @Post("prepare")
  prepare(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(PrepareRollover)) body: z.output<typeof PrepareRollover>) {
    return this.rollover.prepare(schoolCtx(who, req), body);
  }

  @Permission("session.rollover")
  @Post("decisions")
  decide(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(RolloverMoves)) body: RolloverMoves) {
    return this.rollover.decide(schoolCtx(who, req), body);
  }

  @Permission("session.rollover")
  @Post("decisions/undo")
  undo(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(UndoRolloverMoves)) body: UndoRolloverMoves) {
    return this.rollover.undo(schoolCtx(who, req), body.studentIds);
  }

  @Permission("session.rollover")
  @Post("close")
  close(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.rollover.close(schoolCtx(who, req));
  }
}

@Module({ controllers: [AcademicsController, RolloverController], providers: [AcademicsService, RolloverService], exports: [AcademicsService] })
export class AcademicsModule {}
