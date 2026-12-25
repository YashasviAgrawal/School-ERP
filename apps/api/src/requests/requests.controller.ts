import { Body, Controller, Get, HttpCode, Module, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { ActOnRequest, CommentOnRequest, RaiseRequest, RequestExportQuery, RequestQuery, RequestSettings } from "@erp/contracts";
import { z } from "zod";
import { AttendanceModule } from "../attendance/attendance.controller";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission, SignedIn } from "../auth/decorators";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { NoticesModule } from "../notices/notices.controller";
import { RequestsService } from "./requests.service";
import { Exported, xlsxFile } from "../common/export-log";

const MyQuery = z.object({ studentId: z.uuid().optional() });

/** The class teacher's and the office's side: the requests to act on, and the school's settings. */
@Controller("requests")
export class RequestsController {
  constructor(private readonly requests: RequestsService) {}

  @Permission("requests.handle")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(RequestQuery)) q: z.output<typeof RequestQuery>) {
    return this.requests.list(schoolCtx(who, req), q);
  }

  /** The list as an Excel sheet, with the same filters. Before ":id". */
  @Permission("requests.handle")
  @Get("export")
  @Exported("requests")
  async export(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(RequestExportQuery)) q: z.output<typeof RequestExportQuery>) {
    return xlsxFile(await this.requests.export(schoolCtx(who, req), q));
  }

  @Permission("requests.handle", "settings.manage")
  @Get("settings")
  settings(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.requests.settings(schoolCtx(who, req));
  }

  @Permission("settings.manage")
  @Put("settings")
  saveSettings(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(RequestSettings)) body: RequestSettings) {
    return this.requests.saveSettings(schoolCtx(who, req), body);
  }

  @Permission("requests.handle")
  @Get(":id")
  detail(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.requests.detail(schoolCtx(who, req), id, "school");
  }

  /** In review, approve, reject or resolve. */
  @Permission("requests.handle")
  @Patch(":id")
  act(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(ActOnRequest)) body: z.output<typeof ActOnRequest>) {
    return this.requests.act(schoolCtx(who, req), id, body);
  }

  @Permission("requests.handle")
  @Post(":id/comments")
  comment(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(CommentOnRequest)) body: CommentOnRequest) {
    return this.requests.comment(schoolCtx(who, req), id, body, "school");
  }
}

/** The app: a parent raises requests for their children and follows them (the service answers 403 to a student's own sign-in and 404 to staff). */
@Controller("my/requests")
export class MyRequestsController {
  constructor(private readonly requests: RequestsService) {}

  @SignedIn()
  @Get()
  mine(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(MyQuery)) q: z.infer<typeof MyQuery>) {
    return this.requests.mine(schoolCtx(who, req), q.studentId);
  }

  @SignedIn()
  @Post()
  raise(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(RaiseRequest)) body: z.output<typeof RaiseRequest>) {
    return this.requests.raise(schoolCtx(who, req), body);
  }

  @SignedIn()
  @Get(":id")
  detail(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.requests.detail(schoolCtx(who, req), id, "family");
  }

  @SignedIn()
  @Post(":id/comments")
  comment(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(CommentOnRequest)) body: CommentOnRequest) {
    return this.requests.comment(schoolCtx(who, req), id, body, "family");
  }

  /** The certificate the office issued for this request: a short link to its PDF. */
  @SignedIn()
  @Get(":id/certificate")
  certificate(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.requests.certificateLink(schoolCtx(who, req), id);
  }

  @SignedIn()
  @Post(":id/withdraw")
  @HttpCode(200)
  withdraw(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.requests.withdraw(schoolCtx(who, req), id);
  }
}

@Module({
  imports: [NoticesModule, AttendanceModule],
  controllers: [RequestsController, MyRequestsController],
  providers: [RequestsService],
  exports: [RequestsService],
})
export class RequestsModule {}
