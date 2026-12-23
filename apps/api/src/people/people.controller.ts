import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Put, Query, Req, StreamableFile } from "@nestjs/common";
import type { Request } from "express";
import {
  AddDocument,
  AddStaff,
  AdmitStudent,
  AttachFile,
  CommitImport,
  EditImport,
  GuardianInput,
  ImportKind,
  MoveStudent,
  MyPhotoConfirm,
  MyPhotoUpload,
  MyProfileInput,
  type Permission as Perm,
  Phone,
  SetStudentStatus,
  StaffProfileInput,
  StaffQuery,
  StartImport,
  StudentExportQuery,
  StudentQuery,
  UpdateGuardian,
  UpdateStudent,
  UploadRequest,
} from "@erp/contracts";
import { z } from "zod";
import { type SchoolAccess, can } from "../auth/access";
import { Member, Permission, SignedIn } from "../auth/decorators";
import { Errors } from "../common/errors";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { FilesService } from "../files/files.service";
import { disposition } from "../files/store";
import { CertificatesController } from "./certificates.controller";
import { RecordAccessService } from "../privacy/access-log.service";
import { CertificatesService } from "./certificates.service";
import { XLSX } from "./excel";
import { ImportService } from "./import.service";
import { StaffService } from "./staff.service";
import { StudentsService } from "./students.service";
import { ParentsController } from "./parents.controller";
import { LeaversService } from "./leavers.service";
import { ParentsService } from "./parents.service";
import { Exported, xlsxFile } from "../common/export-log";
import { NoticesModule } from "../notices/notices.controller";

const LookupQuery = z.object({ phone: Phone });

@Controller("students")
export class StudentsController {
  constructor(
    private readonly students: StudentsService,
    private readonly access: RecordAccessService,
  ) {}

  @Permission("students.view")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(StudentQuery)) q: z.output<typeof StudentQuery>) {
    return this.students.list(schoolCtx(who, req), q);
  }

  /** The list (or the students picked) as an Excel sheet. */
  @Permission("students.view")
  @Get("export")
  @Exported("students")
  async export(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(StudentExportQuery)) q: z.output<typeof StudentExportQuery>) {
    const { ids, ...filters } = q;
    return xlsxFile(await this.students.export(schoolCtx(who, req), filters, ids));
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
  async get(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    const c = schoolCtx(who, req);
    const student = await this.students.get(c, id);
    await this.access.record(c, student.id, "profile");
    return student;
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
  @Post(":id/app-sign-in")
  @HttpCode(200)
  giveSignIn(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.students.giveSignIn(schoolCtx(who, req), id);
  }

  @Permission("students.manage")
  @Delete(":id/app-sign-in")
  switchOffSignIn(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.students.switchOffSignIn(schoolCtx(who, req), id);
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
  async documentUrl(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Param("docId") docId: string) {
    const c = schoolCtx(who, req);
    const link = await this.students.documentUrl(c, id, docId);
    await this.access.record(c, id, "documents");
    return link;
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

  @Permission("staff.view")
  @Get("export")
  @Exported("staff")
  async export(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(StaffQuery)) q: z.output<typeof StaffQuery>) {
    return xlsxFile(await this.staff.export(schoolCtx(who, req), q));
  }

  @Permission("staff.view")
  @Get("roles")
  roles(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.staff.roles(schoolCtx(who, req));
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

/** The app's My profile for staff: their own profile; they change their photo and address (the service answers 404 to families). */
@Controller("my/profile")
export class MyProfileController {
  constructor(private readonly staff: StaffService) {}

  @SignedIn()
  @Get()
  mine(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.staff.mine(schoolCtx(who, req));
  }

  @SignedIn()
  @Patch()
  update(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(MyProfileInput)) body: z.output<typeof MyProfileInput>) {
    return this.staff.updateMine(schoolCtx(who, req), body);
  }

  @SignedIn()
  @Post("photo/upload")
  @HttpCode(200)
  photoUpload(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(MyPhotoUpload)) body: MyPhotoUpload) {
    return this.staff.myPhotoUpload(schoolCtx(who, req), body);
  }

  @SignedIn()
  @Put("photo")
  setPhoto(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(MyPhotoConfirm)) body: MyPhotoConfirm) {
    return this.staff.setMyPhoto(schoolCtx(who, req), body);
  }
}

/** The app's own view: a parent's children (or the signed-in student), for the child switcher. */
@Controller("my/children")
export class MyChildrenController {
  constructor(private readonly students: StudentsService) {}

  @SignedIn()
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.students.myChildren(schoolCtx(who, req));
  }
}

/** Who may ask to upload each kind of school file. */
const UPLOAD_PERMISSION: Record<string, Perm[]> = {
  "student-photo": ["students.manage"],
  "student-document": ["students.manage"],
  "staff-photo": ["staff.manage"],
  import: ["students.import"],
  "notice-attachment": ["notices.send_school", "notices.send_own"],
  "homework-attachment": ["homework.post"],
};

/**
 * A signed link to upload one of the school's files straight to the store;
 * the screen that uses it then attaches the file (photo, document, import,
 * notice attachment).
 */
@Controller("uploads")
export class UploadsController {
  constructor(private readonly files: FilesService) {}

  @Permission("students.manage", "staff.manage", "students.import", "notices.send_school", "notices.send_own", "homework.post")
  @Post()
  create(@Member() who: SchoolAccess, @Body(new ZodPipe(UploadRequest)) body: UploadRequest) {
    const needs = UPLOAD_PERMISSION[body.purpose];
    if (!needs) throw Errors.validation(`Uploads for "${body.purpose}" aren't made here.`);
    // an Excel import of staff needs "Add and edit staff" instead
    const ok = needs.some((p) => can(who, p)) || (body.purpose === "import" && can(who, "staff.manage"));
    if (!ok) throw Errors.forbidden("upload this kind of file");
    return this.files.createUpload(who.schoolId, body);
  }
}

const workbook = (f: { data: Buffer; fileName: string }) =>
  new StreamableFile(f.data, { type: XLSX, disposition: disposition(f.fileName), length: f.data.length });

/**
 * Excel import of students (Import students) and staff (Add and edit staff):
 * template, checked preview, fixes, import, and a report of the rows to fix.
 * Each kind needs its own permission; the service checks which.
 */
@Controller("imports")
export class ImportsController {
  constructor(private readonly imports: ImportService) {}

  @Permission("students.import", "staff.manage")
  @Get("template/:kind")
  async template(@Member() who: SchoolAccess, @Req() req: Request, @Param("kind", new ZodPipe(ImportKind)) kind: ImportKind) {
    return workbook(await this.imports.template(schoolCtx(who, req), kind));
  }

  @Permission("students.import", "staff.manage")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.imports.list(schoolCtx(who, req));
  }

  @Permission("students.import", "staff.manage")
  @Post()
  start(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(StartImport)) body: StartImport) {
    return this.imports.start(schoolCtx(who, req), body);
  }

  @Permission("students.import", "staff.manage")
  @Get(":id")
  get(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.imports.get(schoolCtx(who, req), id);
  }

  @Permission("students.import", "staff.manage")
  @Patch(":id")
  edit(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(EditImport)) body: EditImport) {
    return this.imports.edit(schoolCtx(who, req), id, body);
  }

  @Permission("students.import", "staff.manage")
  @Post(":id/commit")
  commit(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(CommitImport)) body: z.output<typeof CommitImport>) {
    return this.imports.commit(schoolCtx(who, req), id, body);
  }

  @Permission("students.import", "staff.manage")
  @Post(":id/discard")
  discard(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.imports.discard(schoolCtx(who, req), id);
  }

  @Permission("students.import", "staff.manage")
  @Get(":id/problems")
  async problems(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return workbook(await this.imports.errorReport(schoolCtx(who, req), id));
  }
}

@Module({
  imports: [NoticesModule],
  controllers: [
    StudentsController,
    StaffController,
    MyProfileController,
    MyChildrenController,
    UploadsController,
    ImportsController,
    CertificatesController,
    ParentsController,
  ],
  providers: [StudentsService, StaffService, ImportService, CertificatesService, ParentsService, LeaversService],
})
export class PeopleModule {}
