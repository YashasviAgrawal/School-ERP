import { Body, Controller, Get, Module, Param, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { AccessLogQuery, AcceptPrivacy, AnswerDataRequest, DataRequestQuery, EraseStudentData, NewDataRequest, PrivacyContact } from "@erp/contracts";
import { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { deviceName } from "../auth/auth.controller";
import { Member, Permission, SignedIn } from "../auth/decorators";
import { Errors } from "../common/errors";
import { schoolCtx, UUID } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { NoticesModule } from "../notices/notices.controller";
import { RecordAccessService } from "./access-log.service";
import { PrivacyService } from "./privacy.service";

const ContactBody = z.object({ contact: PrivacyContact.nullable() });
const RecordBody = z.intersection(NewDataRequest, z.object({ guardianUserId: z.uuid() }));
const AccessQuery = AccessLogQuery;

/** The signed-in person's own privacy: the notice, accepting it, and their family's requests. */
@Controller("my")
export class MyPrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @SignedIn()
  @Get("privacy")
  view(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.privacy.view(schoolCtx(who, req));
  }

  @SignedIn()
  @Post("privacy/accept")
  accept(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(AcceptPrivacy)) body: z.output<typeof AcceptPrivacy>) {
    return this.privacy.accept(schoolCtx(who, req), body.version, deviceName(req.headers["user-agent"]));
  }

  @SignedIn()
  @Get("data-requests")
  mine(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.privacy.mine(schoolCtx(who, req));
  }

  // parents only: the service answers 403 to a student's own sign-in and 404 to staff
  @SignedIn()
  @Post("data-requests")
  ask(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(NewDataRequest)) body: z.output<typeof NewDataRequest>) {
    return this.privacy.ask(schoolCtx(who, req), body);
  }

  @SignedIn()
  @Get("data-requests/:id/file")
  file(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.privacy.myCopyLink(schoolCtx(who, req), id);
  }
}

/** The school's side: the notice's acceptance, families' requests and the access log. */
@Controller("privacy")
export class PrivacyController {
  constructor(
    private readonly privacy: PrivacyService,
    private readonly access: RecordAccessService,
  ) {}

  @Permission("privacy.manage")
  @Get()
  summary(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.privacy.summary(schoolCtx(who, req));
  }

  @Permission("privacy.manage")
  @Put("contact")
  contact(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(ContactBody)) body: z.output<typeof ContactBody>) {
    return this.privacy.setContact(schoolCtx(who, req), body.contact);
  }

  @Permission("privacy.manage")
  @Get("requests")
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(DataRequestQuery)) q: z.output<typeof DataRequestQuery>) {
    return this.privacy.list(schoolCtx(who, req), q);
  }

  /** A request made at the office or in writing, recorded for the family. */
  @Permission("privacy.manage")
  @Post("requests")
  record(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(RecordBody)) body: z.output<typeof RecordBody>) {
    return this.privacy.record(schoolCtx(who, req), body);
  }

  @Permission("privacy.manage")
  @Post("requests/:id/answer")
  answer(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(AnswerDataRequest)) body: z.output<typeof AnswerDataRequest>,
  ) {
    return this.privacy.answer(schoolCtx(who, req), id, body.action, body.reply || undefined);
  }

  @Permission("privacy.manage")
  @Post("requests/:id/copy")
  copy(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.privacy.makeCopy(schoolCtx(who, req), id);
  }

  @Permission("privacy.manage")
  @Get("requests/:id/file")
  file(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.privacy.copyLinkForSchool(schoolCtx(who, req), id);
  }

  @Permission("privacy.manage")
  @Get("requests/:id/erase")
  erasePreview(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.privacy.erasePreview(schoolCtx(who, req), id);
  }

  @Permission("privacy.manage")
  @Post("requests/:id/erase")
  erase(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(EraseStudentData)) body: z.output<typeof EraseStudentData>,
  ) {
    return this.privacy.erase(schoolCtx(who, req), id, body.confirm, body.reply || undefined);
  }

  /** Who opened which child's record: filter by child, member of staff, what and when. */
  @Permission("privacy.manage")
  @Get("access-log")
  accessLog(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(AccessQuery)) q: z.output<typeof AccessQuery>) {
    if (q.studentId && !UUID.test(q.studentId)) throw Errors.notFound("Student");
    return this.access.list(schoolCtx(who, req), q);
  }
}

@Module({
  imports: [NoticesModule],
  controllers: [MyPrivacyController, PrivacyController],
  providers: [PrivacyService],
})
export class PrivacyModule {}
