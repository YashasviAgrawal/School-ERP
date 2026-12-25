import { Body, Controller, Delete, Get, HttpCode, Module, Param, Post, Put, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import {
  NoticeAudience,
  NoticeInput,
  NoticeExportQuery,
  NoticeQuery,
  NoticeStudentQuery,
  NotificationQuery,
  NotifyPrefs,
  NotifySettings,
  ReceiptQuery,
  RegisterDevice,
  SendNotice,
} from "@erp/contracts";
import { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission, SignedIn } from "../auth/decorators";
import { Exported, xlsxFile } from "../common/export-log";
import { schoolCtx } from "../common/school-ctx";
import { langOf, sayItem } from "../common/speak";
import { ZodPipe } from "../common/zod.pipe";
import { FilesModule } from "../files/files.module";
import { ChannelsModule } from "../notify/channels";
import { NotifyService } from "../notify/notify.service";
import { NoticesService } from "./notices.service";

const PageQuery = z.object({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  unread: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});
const ForgetDevice = z.object({ token: z.string().min(10).max(200) });

/**
 * Notices from the office (and teachers, to their own classes): write, pick
 * who gets it, send now or at a time, and see who has read and acknowledged it.
 */
@Controller("notices")
export class NoticesController {
  constructor(private readonly notices: NoticesService) {}

  @Permission("notices.send_school", "notices.send_own")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(NoticeQuery)) q: z.output<typeof NoticeQuery>) {
    return this.notices.list(schoolCtx(who, req), q);
  }

  /** Notices as an Excel sheet, with the list's filters and the read and acknowledged counts. Before ":id". */
  @Permission("notices.send_school", "notices.send_own")
  @Get("export")
  @Exported("notices")
  async export(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(NoticeExportQuery)) q: z.output<typeof NoticeExportQuery>) {
    return xlsxFile(await this.notices.export(schoolCtx(who, req), q));
  }

  /** The classes, sections and roles this person may send to. */
  @Permission("notices.send_school", "notices.send_own")
  @Get("options")
  options(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.notices.options(schoolCtx(who, req));
  }

  /** Students studying this year, by name or admission number, to send a notice to (the school's senders only). */
  @Permission("notices.send_school")
  @Get("students")
  students(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(NoticeStudentQuery)) q: NoticeStudentQuery) {
    return this.notices.findStudents(schoolCtx(who, req), q);
  }

  /** How many people an audience reaches, and how many of them have no app. */
  @Permission("notices.send_school", "notices.send_own")
  @Post("preview")
  @HttpCode(200)
  preview(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(NoticeAudience)) body: z.output<typeof NoticeAudience>) {
    return this.notices.preview(schoolCtx(who, req), body);
  }

  @Permission("settings.manage", "notices.send_school")
  @Get("settings")
  settings(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.notices.settings(schoolCtx(who, req));
  }

  @Permission("settings.manage")
  @Put("settings")
  saveSettings(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(NotifySettings)) body: NotifySettings) {
    return this.notices.saveSettings(schoolCtx(who, req), body);
  }

  @Permission("notices.send_school", "notices.send_own")
  @Post()
  create(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(NoticeInput)) body: z.output<typeof NoticeInput>) {
    return this.notices.create(schoolCtx(who, req), body);
  }

  @Permission("notices.send_school", "notices.send_own")
  @Get(":id")
  detail(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.notices.detail(schoolCtx(who, req), id);
  }

  @Permission("notices.send_school", "notices.send_own")
  @Put(":id")
  update(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(NoticeInput)) body: z.output<typeof NoticeInput>) {
    return this.notices.update(schoolCtx(who, req), id, body);
  }

  @Permission("notices.send_school", "notices.send_own")
  @Delete(":id")
  @HttpCode(204)
  async remove(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    await this.notices.remove(schoolCtx(who, req), id);
  }

  /** Send now, or at sendAt. */
  @Permission("notices.send_school", "notices.send_own")
  @Post(":id/send")
  @HttpCode(200)
  send(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(SendNotice)) body: SendNotice) {
    return this.notices.send(schoolCtx(who, req), id, body);
  }

  @Permission("notices.send_school", "notices.send_own")
  @Post(":id/cancel")
  @HttpCode(200)
  cancel(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.notices.cancel(schoolCtx(who, req), id);
  }

  @Permission("notices.send_school", "notices.send_own")
  @Post(":id/duplicate")
  duplicate(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.notices.duplicate(schoolCtx(who, req), id);
  }

  @Permission("notices.send_school", "notices.send_own")
  @Get(":id/receipts")
  receipts(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Query(new ZodPipe(ReceiptQuery)) q: z.output<typeof ReceiptQuery>) {
    return this.notices.receipts(schoolCtx(who, req), id, q);
  }
}

/** The signed-in person's own notices (parents, students, staff alike). */
@Controller("my/notices")
export class MyNoticesController {
  constructor(private readonly notices: NoticesService) {}

  @SignedIn()
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(PageQuery)) q: z.output<typeof PageQuery>) {
    return this.notices.myNotices(schoolCtx(who, req), q);
  }

  @SignedIn()
  @Get(":id")
  open(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.notices.myNotice(schoolCtx(who, req), id);
  }

  @SignedIn()
  @Post(":id/acknowledge")
  @HttpCode(200)
  acknowledge(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.notices.acknowledge(schoolCtx(who, req), id);
  }
}

/** The app's inbox, its push token and what the person mutes. */
@Controller("notifications")
export class NotificationsController {
  constructor(private readonly notices: NoticesService) {}

  @SignedIn()
  @Get()
  async list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(NotificationQuery)) q: z.output<typeof NotificationQuery>) {
    const page = await this.notices.inbox(schoolCtx(who, req), q);
    // in the app's language (Accept-Language), whichever language the alert was first sent in
    const lang = langOf(req.headers["accept-language"]);
    return { ...page, items: page.items.map((n) => sayItem(n, lang)) };
  }

  @SignedIn()
  @Post("read-all")
  @HttpCode(200)
  readAll(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.notices.read(schoolCtx(who, req), "all");
  }

  @SignedIn()
  @Get("prefs")
  prefs(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.notices.prefs(schoolCtx(who, req));
  }

  @SignedIn()
  @Put("prefs")
  savePrefs(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(NotifyPrefs)) body: NotifyPrefs) {
    return this.notices.savePrefs(schoolCtx(who, req), body);
  }

  @SignedIn()
  @Put("devices")
  register(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(RegisterDevice)) body: z.output<typeof RegisterDevice>) {
    return this.notices.registerDevice(schoolCtx(who, req), body);
  }

  @SignedIn()
  @Post("devices/forget")
  @HttpCode(204)
  async forget(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(ForgetDevice)) body: z.output<typeof ForgetDevice>) {
    await this.notices.forgetDevice(schoolCtx(who, req), body.token);
  }

  @SignedIn()
  @Post(":id/read")
  @HttpCode(200)
  read(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.notices.read(schoolCtx(who, req), id);
  }
}

@Module({
  imports: [FilesModule, ChannelsModule],
  controllers: [NoticesController, MyNoticesController, NotificationsController],
  providers: [NoticesService, NotifyService],
  exports: [NotifyService, NoticesService],
})
export class NoticesModule {}
