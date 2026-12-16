import { Body, Controller, Delete, Get, Module, Param, Patch, Post, Put, Query, Req, StreamableFile } from "@nestjs/common";
import type { Request } from "express";
import {
  CancelReceiptBody,
  CollectBody,
  ConcessionBody,
  CopyFeePlanBody,
  DuesQuery,
  FeeHeadBody,
  FeeHeadOrder,
  FeePlanBody,
  FeeSettingsBody,
  GatewayBody,
  IsoDate,
  PaymentMode,
  StudentConcessionsBody,
  StudentHeadsBody,
  WaiveFineBody,
} from "@erp/contracts";
import { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission, SignedIn } from "../auth/decorators";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { disposition } from "../files/store";
import { NoticesModule } from "../notices/notices.controller";
import { XLSX } from "../people/excel";
import { FeesService } from "./fees.service";
import { FeeSetupService } from "./setup.service";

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
const MyQuery = z.object({ studentId: z.uuid().optional() });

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
  constructor(private readonly fees: FeesService) {}

  @Permission("fees.view", "recovery.view")
  @Get("students/:id")
  student(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.fees.studentFees(schoolCtx(who, req), id);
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
  async exportReceipts(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(ReceiptQuery)) q: z.infer<typeof ReceiptQuery>) {
    const f = await this.fees.exportReceipts(schoolCtx(who, req), q);
    return new StreamableFile(f.data, { type: XLSX, disposition: disposition(f.fileName), length: f.data.length });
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
  async exportDues(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(DuesQuery)) q: z.output<typeof DuesQuery>) {
    const f = await this.fees.exportDues(schoolCtx(who, req), q);
    return new StreamableFile(f.data, { type: XLSX, disposition: disposition(f.fileName), length: f.data.length });
  }
}

/** The app: a child's fees and receipts. */
@Controller("my/fees")
export class MyFeesController {
  constructor(private readonly fees: FeesService) {}

  @SignedIn()
  @Get()
  mine(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(MyQuery)) q: z.infer<typeof MyQuery>) {
    return this.fees.myFees(schoolCtx(who, req), q.studentId);
  }

  @SignedIn()
  @Get("receipts/:id")
  receipt(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.fees.myReceiptLink(schoolCtx(who, req), id);
  }
}

@Module({
  imports: [NoticesModule],
  controllers: [FeeSetupController, FeesController, MyFeesController],
  providers: [FeeSetupService, FeesService],
  exports: [FeesService],
})
export class FeesModule {}
