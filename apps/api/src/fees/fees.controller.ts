import { Body, Controller, Delete, Get, Headers, HttpCode, Module, Param, Patch, Post, Put, Query, type RawBodyRequest, Req, Res } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import {
  CancelCreditBody,
  CancelReceiptBody,
  CarryBody,
  CollectBody,
  ConcessionBody,
  CopyFeePlanBody,
  DuesQuery,
  FeeHeadBody,
  FeeHeadOrder,
  FollowUpBody,
  FeePlanBody,
  FeeSettingsBody,
  GatewayBody,
  IsoDate,
  OrderBody,
  PaymentMode,
  RefundBody,
  RefundQuery,
  RemindBody,
  StudentConcessionsBody,
  StudentHeadsBody,
  WaiveFineBody,
} from "@erp/contracts";
import { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission, Public, SignedIn } from "../auth/decorators";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { env } from "../config/env";
import { NoticesModule } from "../notices/notices.controller";
import { RecordAccessService } from "../privacy/access-log.service";
import { CreditsService } from "./credits.service";
import { FeesService } from "./fees.service";
import { messagePage, newNonce, payCsp, payPage } from "./pay-page";
import { PaymentsService } from "./payments.service";
import { RecoveryService } from "./recovery.service";
import { FeeSetupService } from "./setup.service";
import { Exported, xlsxFile } from "../common/export-log";

const ReceiptQuery = z.object({
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  mode: PaymentMode.optional(),
  status: z.enum(["paid", "cancelled"]).optional(),
  source: z.enum(["counter", "online"]).optional(),
  classId: z.string().optional(),
  q: z.string().trim().max(60).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
const MyQuery = z.object({ studentId: z.uuid().optional(), year: z.uuid().optional() });

/** Fee heads, concessions, class plans and the school's fee settings. */
@Controller("fees")
export class FeeSetupController {
  constructor(private readonly setup: FeeSetupService) {}

  @Permission("fees.view", "fees.manage")
  @Get("heads")
  heads(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.setup.heads(schoolCtx(who, req));
  }

  @Permission("fees.manage")
  @Post("heads")
  createHead(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(FeeHeadBody)) body: z.output<typeof FeeHeadBody>) {
    return this.setup.createHead(schoolCtx(who, req), body);
  }

  @Permission("fees.manage")
  @Put("heads/order")
  reorder(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(FeeHeadOrder)) body: z.output<typeof FeeHeadOrder>) {
    return this.setup.reorderHeads(schoolCtx(who, req), body.ids);
  }

  @Permission("fees.manage")
  @Patch("heads/:id")
  updateHead(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(FeeHeadBody)) body: z.output<typeof FeeHeadBody>) {
    return this.setup.updateHead(schoolCtx(who, req), id, body);
  }

  @Permission("fees.manage")
  @Delete("heads/:id")
  removeHead(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.setup.removeHead(schoolCtx(who, req), id);
  }

  @Permission("fees.manage")
  @Post("heads/:id/restore")
  restoreHead(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.setup.restoreHead(schoolCtx(who, req), id);
  }

  @Permission("fees.view", "fees.manage", "fees.waive")
  @Get("concessions")
  concessions(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.setup.concessions(schoolCtx(who, req));
  }

  @Permission("fees.manage")
  @Post("concessions")
  createConcession(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(ConcessionBody)) body: z.output<typeof ConcessionBody>) {
    return this.setup.saveConcession(schoolCtx(who, req), null, body);
  }

  @Permission("fees.manage")
  @Patch("concessions/:id")
  updateConcession(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(ConcessionBody)) body: z.output<typeof ConcessionBody>,
  ) {
    return this.setup.saveConcession(schoolCtx(who, req), id, body);
  }

  @Permission("fees.manage")
  @Delete("concessions/:id")
  removeConcession(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.setup.removeConcession(schoolCtx(who, req), id);
  }

  @Permission("fees.view", "fees.manage")
  @Get("plans")
  plans(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.setup.plans(schoolCtx(who, req));
  }

  @Permission("fees.view", "fees.manage")
  @Get("plans/:classId")
  plan(@Member() who: SchoolAccess, @Req() req: Request, @Param("classId") classId: string) {
    return this.setup.plan(schoolCtx(who, req), classId);
  }

  @Permission("fees.manage")
  @Put("plans/:classId")
  savePlan(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("classId") classId: string,
    @Body(new ZodPipe(FeePlanBody)) body: z.output<typeof FeePlanBody>,
  ) {
    return this.setup.savePlan(schoolCtx(who, req), classId, body);
  }

  @Permission("fees.manage")
  @Post("plans/:classId/publish")
  publish(@Member() who: SchoolAccess, @Req() req: Request, @Param("classId") classId: string) {
    return this.setup.publish(schoolCtx(who, req), classId);
  }

  @Permission("fees.manage")
  @Post("plans/:classId/unpublish")
  unpublish(@Member() who: SchoolAccess, @Req() req: Request, @Param("classId") classId: string) {
    return this.setup.unpublish(schoolCtx(who, req), classId);
  }

  @Permission("fees.manage")
  @Post("plans/:classId/copy")
  copy(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("classId") classId: string,
    @Body(new ZodPipe(CopyFeePlanBody)) body: z.output<typeof CopyFeePlanBody>,
  ) {
    return this.setup.copy(schoolCtx(who, req), classId, body.classIds);
  }

  @Permission("fees.manage")
  @Delete("plans/:classId")
  removePlan(@Member() who: SchoolAccess, @Req() req: Request, @Param("classId") classId: string) {
    return this.setup.removePlan(schoolCtx(who, req), classId);
  }

  @Permission("fees.manage")
  @Get("settings")
  settings(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.setup.settings(schoolCtx(who, req));
  }

  @Permission("fees.manage")
  @Put("settings")
  saveSettings(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(FeeSettingsBody)) body: z.output<typeof FeeSettingsBody>) {
    return this.setup.saveSettings(schoolCtx(who, req), body);
  }

  @Permission("fees.manage")
  @Put("settings/gateway")
  saveGateway(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(GatewayBody)) body: z.output<typeof GatewayBody>) {
    return this.setup.saveGateway(schoolCtx(who, req), body);
  }
}

/** A student's fees, the counter, receipts and who owes what. */
@Controller("fees")
export class FeesController {
  constructor(
    private readonly fees: FeesService,
    private readonly credits: CreditsService,
    private readonly access: RecordAccessService,
  ) {}

  @Permission("fees.view", "recovery.view")
  @Get("students/:id")
  async student(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    const c = schoolCtx(who, req);
    const fees = await this.fees.studentFees(c, id);
    await this.access.record(c, id, "fees");
    return fees;
  }

  @Permission("fees.manage")
  @Put("students/:id/heads")
  heads(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(StudentHeadsBody)) body: z.output<typeof StudentHeadsBody>,
  ) {
    return this.fees.setHeads(schoolCtx(who, req), id, body);
  }

  @Permission("fees.waive")
  @Put("students/:id/concessions")
  concessions(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(StudentConcessionsBody)) body: z.output<typeof StudentConcessionsBody>,
  ) {
    return this.fees.setConcessions(schoolCtx(who, req), id, body);
  }

  @Permission("fees.waive")
  @Post("students/:id/waive")
  waive(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(WaiveFineBody)) body: z.output<typeof WaiveFineBody>) {
    return this.fees.waive(schoolCtx(who, req), id, body);
  }

  @Permission("fees.collect")
  @Post("receipts")
  collect(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(CollectBody)) body: z.output<typeof CollectBody>) {
    return this.fees.collect(schoolCtx(who, req), body);
  }

  @Permission("fees.view")
  @Get("receipts")
  receipts(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(ReceiptQuery)) q: z.infer<typeof ReceiptQuery>) {
    return this.fees.receipts(schoolCtx(who, req), q);
  }

  @Permission("fees.view")
  @Get("receipts/export")
  @Exported("fee_receipts")
  async exportReceipts(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(ReceiptQuery)) q: z.infer<typeof ReceiptQuery>) {
    return xlsxFile(await this.fees.exportReceipts(schoolCtx(who, req), q));
  }

  @Permission("fees.view")
  @Get("receipts/:id")
  receipt(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.fees.receipt(schoolCtx(who, req), id);
  }

  @Permission("fees.view")
  @Get("receipts/:id/pdf")
  pdf(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.fees.receiptLink(schoolCtx(who, req), id);
  }

  @Permission("fees.refund")
  @Post("students/:id/refunds")
  refund(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(RefundBody)) body: z.output<typeof RefundBody>) {
    return this.credits.refund(schoolCtx(who, req), id, body);
  }

  @Permission("fees.refund")
  @Post("students/:id/carry")
  carry(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(CarryBody)) body: z.output<typeof CarryBody>) {
    return this.credits.carry(schoolCtx(who, req), id, body);
  }

  @Permission("fees.refund")
  @Post("credits/:id/cancel")
  cancelCredit(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(CancelCreditBody)) body: z.output<typeof CancelCreditBody>,
  ) {
    return this.credits.cancel(schoolCtx(who, req), id, body.reason);
  }

  @Permission("fees.view")
  @Get("refunds")
  refunds(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(RefundQuery)) q: z.output<typeof RefundQuery>) {
    return this.credits.list(schoolCtx(who, req), q);
  }

  @Permission("fees.cancel")
  @Post("receipts/:id/cancel")
  cancel(
    @Member() who: SchoolAccess,
    @Req() req: Request,
    @Param("id") id: string,
    @Body(new ZodPipe(CancelReceiptBody)) body: z.output<typeof CancelReceiptBody>,
  ) {
    return this.fees.cancel(schoolCtx(who, req), id, body.reason);
  }

  @Permission("fees.collect", "fees.cancel")
  @Post("receipts/:id/remake")
  remake(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.fees.remake(schoolCtx(who, req), id);
  }

  @Permission("fees.view", "recovery.view")
  @Get("dues")
  dues(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(DuesQuery)) q: z.output<typeof DuesQuery>) {
    return this.fees.dues(schoolCtx(who, req), q);
  }

  @Permission("fees.view", "recovery.view")
  @Get("dues/export")
  @Exported("fee_dues")
  async exportDues(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(DuesQuery)) q: z.output<typeof DuesQuery>) {
    return xlsxFile(await this.fees.exportDues(schoolCtx(who, req), q));
  }
}

/** The principal's recovery view, reminders and the office's call notes. */
@Controller("fees")
export class RecoveryController {
  constructor(private readonly recovery: RecoveryService) {}

  @Permission("recovery.view")
  @Get("recovery")
  view(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.recovery.recovery(schoolCtx(who, req));
  }

  @Permission("recovery.remind")
  @Post("reminders")
  remind(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(RemindBody)) body: z.output<typeof RemindBody>) {
    return this.recovery.remind(schoolCtx(who, req), body.studentIds);
  }

  @Permission("recovery.remind")
  @Post("students/:id/follow-ups")
  followUp(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(FollowUpBody)) body: z.output<typeof FollowUpBody>) {
    return this.recovery.followUp(schoolCtx(who, req), id, body);
  }
}

/** The app: a child's fees and receipts, and paying online. */
@Controller("my/fees")
export class MyFeesController {
  constructor(
    private readonly fees: FeesService,
    private readonly payments: PaymentsService,
  ) {}

  @SignedIn()
  @Get()
  mine(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(MyQuery)) q: z.infer<typeof MyQuery>) {
    return this.fees.myFees(schoolCtx(who, req), q.studentId, q.year);
  }

  @SignedIn()
  @Get("receipts/:id")
  receipt(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.fees.myReceiptLink(schoolCtx(who, req), id);
  }

  // parents only: the service answers 404 to staff and 403 to a student's own sign-in
  @SignedIn()
  @Post("orders")
  start(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(OrderBody)) body: z.output<typeof OrderBody>) {
    return this.payments.start(schoolCtx(who, req), body);
  }

  @SignedIn()
  @Get("orders/:id")
  order(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.payments.order(schoolCtx(who, req), id);
  }
}

/** Where "Back to the app" may go: the school's web apps, or an app's own link scheme. */
function safeBack(back: unknown): string | null {
  if (typeof back !== "string" || back.length > 300) return null;
  if (env().WEB_ORIGINS.some((o) => back === o || back.startsWith(`${o}/`))) return back;
  const scheme = /^([a-z][a-z0-9+.-]{1,30}):\/\/[^\s"'<>]*$/i.exec(back)?.[1]?.toLowerCase();
  return scheme && !["http", "https", "javascript", "data", "file", "vbscript", "blob"].includes(scheme) ? back : null;
}

/**
 * The payment page the app opens in the browser. The signed link is the
 * permission: it names one school and one order, and expires.
 */
@Public()
@Controller("pay")
export class PayController {
  constructor(private readonly payments: PaymentsService) {}

  private html(res: Response, status: number, page: (nonce: string) => string) {
    const nonce = newNonce();
    res.status(status);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Security-Policy", payCsp(nonce));
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.send(page(nonce));
  }

  @Get(":token")
  async page(@Param("token") token: string, @Query("back") back: unknown, @Res() res: Response) {
    const d = await this.payments.page(token, safeBack(back)).catch(() => null);
    if (!d) return this.html(res, 404, (n) => messagePage(null, "This payment link has expired", "No money was taken. Start again from Fees in the app.", n));
    return this.html(res, 200, (n) => payPage(d, n));
  }

  @Post(":token/test")
  async test(@Param("token") token: string, @Query("back") back: unknown, @Body() body: { outcome?: unknown }, @Res() res: Response) {
    await this.payments.payTest(token, body?.outcome === "fail" ? "fail" : "success");
    const b = safeBack(back);
    res.redirect(303, `${env().PUBLIC_API_URL.replace(/\/$/, "")}/api/v2/pay/${token}${b ? `?back=${encodeURIComponent(b)}` : ""}`);
  }

  @Post(":token/razorpay")
  razorpay(@Param("token") token: string, @Body() body: Record<string, unknown>) {
    return this.payments.payRazorpay(token, body ?? {});
  }
}

/** Razorpay's webhook for one school: signed with that school's webhook secret. */
@Public()
@SkipThrottle()
@Controller("webhooks")
export class WebhooksController {
  constructor(private readonly payments: PaymentsService) {}

  @Post("razorpay/:schoolId")
  @HttpCode(200)
  razorpay(
    @Param("schoolId") schoolId: string,
    @Req() req: RawBodyRequest<Request>,
    @Headers("x-razorpay-signature") signature: string | undefined,
    @Body() body: unknown,
  ) {
    return this.payments.webhook(schoolId, req.rawBody, signature ?? "", body);
  }
}

@Module({
  imports: [NoticesModule],
  controllers: [FeeSetupController, FeesController, RecoveryController, MyFeesController, PayController, WebhooksController],
  providers: [FeeSetupService, FeesService, CreditsService, PaymentsService, RecoveryService],
  exports: [FeesService, RecoveryService],
})
export class FeesModule {}
