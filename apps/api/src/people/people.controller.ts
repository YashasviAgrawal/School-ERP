import { Body, Controller, Delete, Get, Module, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import {
  AddDocument,
  AddStaff,
  AdmitStudent,
  AttachFile,
  GuardianInput,
  MoveStudent,
  type Permission as Perm,
  Phone,
  SetStudentStatus,
  StaffProfileInput,
  StaffQuery,
  StudentQuery,
  UpdateGuardian,
  UpdateStudent,
  UploadRequest,
} from "@erp/contracts";
import { z } from "zod";
import { type SchoolAccess, can } from "../auth/access";
import { Member, Permission } from "../auth/decorators";
import { Errors } from "../common/errors";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { FilesService } from "../files/files.service";
import { StaffService } from "./staff.service";
import { StudentsService } from "./students.service";

const LookupQuery = z.object({ phone: Phone });

@Controller("students")
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @Permission("students.view")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(StudentQuery)) q: z.output<typeof StudentQuery>) {
    return this.students.list(schoolCtx(who, req), q);
  }

  /** "Is this number already a parent here?", for linking a sibling at admission. */
  @Permission("students.manage")
  @Get("guardian-lookup")
  lookup(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(LookupQuery)) q: z.output<typeof LookupQuery>) {
    return this.students.lookup(schoolCtx(who, req), q.phone);
  }

  @Permission("students.manage")
  @Post()
  admit(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(AdmitStudent)) body: z.output<typeof AdmitStudent>) {
    return this.students.admit(schoolCtx(who, req), body);
  }

  @Permission("students.view")
  @Get(":id")
  get(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.students.get(schoolCtx(who, req), id);
  }

  @Permission("students.manage")
  @Patch(":id")
  update(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(UpdateStudent)) body: z.output<typeof UpdateStudent>) {
    return this.students.update(schoolCtx(who, req), id, body);
  }

  @Permission("students.manage")
  @Put(":id/section")
  move(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(MoveStudent)) body: MoveStudent) {
    return this.students.move(schoolCtx(who, req), id, body);
  }

  @Permission("students.manage")
  @Put(":id/status")
  status(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(SetStudentStatus)) body: SetStudentStatus) {
    return this.students.setStatus(schoolCtx(who, req), id, body);
  }

  @Permission("students.manage")
  @Post(":id/guardians")
  addGuardian(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(GuardianInput)) body: z.output<typeof GuardianInput>,
  ) {
    return this.students.addGuardian(schoolCtx(who, req), id, body);
  }

  @Permission("students.manage")
  @Patch(":id/guardians/:guardianId")
  updateGuardian(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Param("guardianId") guardianId: string,
    @Body(new ZodPipe(UpdateGuardian)) body: UpdateGuardian,
  ) {
    return this.students.updateGuardian(schoolCtx(who, req), id, guardianId, body);
  }

  @Permission("students.manage")
  @Delete(":id/guardians/:guardianId")
  removeGuardian(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("guardianId") guardianId: string) {
    return this.students.removeGuardian(schoolCtx(who, req), id, guardianId);
  }

  @Permission("students.manage")
  @Put(":id/photo")
  setPhoto(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(AttachFile)) body: AttachFile) {
    return this.students.setPhoto(schoolCtx(who, req), id, body);
  }

  @Permission("students.manage")
  @Delete(":id/photo")
  removePhoto(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.students.removePhoto(schoolCtx(who, req), id);
  }

  @Permission("students.manage")
  @Post(":id/documents")
  addDocument(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(AddDocument)) body: z.output<typeof AddDocument>) {
    return this.students.addDocument(schoolCtx(who, req), id, body);
  }

  @Permission("students.manage")
  @Delete(":id/documents/:docId")
  removeDocument(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("docId") docId: string) {
    return this.students.removeDocument(schoolCtx(who, req), id, docId);
  }

  @Permission("students.manage")
  @Get(":id/documents/:docId/url")
  documentUrl(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("docId") docId: string) {
    return this.students.documentUrl(schoolCtx(who, req), id, docId);
  }
}

@Controller("staff")
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Permission("staff.view")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(StaffQuery)) q: z.output<typeof StaffQuery>) {
    return this.staff.list(schoolCtx(who, req), q);
  }

  @Permission("staff.manage")
  @Post()
  add(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(AddStaff)) body: z.output<typeof AddStaff>) {
    return this.staff.add(schoolCtx(who, req), body);
  }

  @Permission("staff.view")
  @Get(":id")
  get(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.staff.get(schoolCtx(who, req), id);
  }

  @Permission("staff.manage")
  @Patch(":id")
  update(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(StaffProfileInput)) body: z.output<typeof StaffProfileInput>,
  ) {
    return this.staff.updateProfile(schoolCtx(who, req), id, body);
  }

  @Permission("staff.manage")
  @Put(":id/photo")
  setPhoto(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(AttachFile)) body: AttachFile) {
    return this.staff.setPhoto(schoolCtx(who, req), id, body);
  }
}

/** Who may ask to upload each kind of school file. */
const UPLOAD_PERMISSION: Record<string, Perm> = {
  "student-photo": "students.manage",
  "student-document": "students.manage",
  "staff-photo": "staff.manage",
  import: "students.import",
};

/**
 * A signed link to upload one of the school's files straight to the store;
 * the screen that uses it then attaches the file (photo, document, import).
 */
@Controller("uploads")
export class UploadsController {
  constructor(private readonly files: FilesService) {}

  @Permission("students.manage", "staff.manage", "students.import")
  @Post()
  create(@Member() who: SchoolAccess, @Body(new ZodPipe(UploadRequest)) body: UploadRequest) {
    const needs = UPLOAD_PERMISSION[body.purpose];
    if (!needs) throw Errors.validation(`Uploads for "${body.purpose}" aren't made here.`);
    // an Excel import of staff needs "Add and edit staff" instead
    const ok = can(who, needs) || (body.purpose === "import" && can(who, "staff.manage"));
    if (!ok) throw Errors.forbidden("upload this kind of file");
    return this.files.createUpload(who.schoolId, body);
  }
}

@Module({ controllers: [StudentsController, StaffController, UploadsController], providers: [StudentsService, StaffService] })
export class PeopleModule {}
