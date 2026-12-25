import { Body, Controller, Get, Param, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { CancelCertificate, CertificateExportQuery, CertificateQuery, IssueCertificate } from "@erp/contracts";
import type { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission } from "../auth/decorators";
import { Exported, xlsxFile } from "../common/export-log";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { CertificatesService } from "./certificates.service";

/** Bonafide, transfer and character certificates (Issue certificates). */
@Controller("certificates")
export class CertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @Permission("certificates.issue")
  @Get()
  list(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(CertificateQuery)) q: z.output<typeof CertificateQuery>) {
    return this.certificates.list(schoolCtx(who, req), q);
  }

  /** The register as an Excel sheet, with the list's filters. Before ":id". */
  @Permission("certificates.issue")
  @Get("export")
  @Exported("certificates")
  async export(@Member() who: SchoolAccess, @Req() req: Request, @Query(new ZodPipe(CertificateExportQuery)) q: z.output<typeof CertificateExportQuery>) {
    return xlsxFile(await this.certificates.export(schoolCtx(who, req), q));
  }

  @Permission("certificates.issue")
  @Post()
  issue(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(IssueCertificate)) body: z.output<typeof IssueCertificate>) {
    return this.certificates.issue(schoolCtx(who, req), body);
  }

  @Permission("certificates.issue")
  @Get(":id")
  get(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.certificates.get(schoolCtx(who, req), id);
  }

  @Permission("certificates.issue")
  @Get(":id/url")
  url(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.certificates.url(schoolCtx(who, req), id);
  }

  @Permission("certificates.issue")
  @Post(":id/cancel")
  cancel(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(CancelCertificate)) body: CancelCertificate) {
    return this.certificates.cancel(schoolCtx(who, req), id, body.reason);
  }

  @Permission("certificates.issue")
  @Post(":id/retry")
  retry(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string) {
    return this.certificates.retry(schoolCtx(who, req), id);
  }
}
