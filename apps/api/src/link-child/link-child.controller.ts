import { Body, Controller, Get, HttpCode, Module, Param, Post, Query, Req } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request } from "express";
import { ConfirmLink, LinkSchoolsQuery, StartLink } from "@erp/contracts";
import type { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, SignedIn } from "../auth/decorators";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { NoticesModule } from "../notices/notices.controller";
import { LinkChildService } from "./link-child.service";

/** A parent adds a child whose record has the other parent's number, with a code sent to that number. */
@Controller("my/link-child")
export class LinkChildController {
  constructor(private readonly link: LinkChildService) {}

  @SignedIn()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get("schools")
  schools(@Member() who: SchoolAccess, @Query(new ZodPipe(LinkSchoolsQuery)) q: LinkSchoolsQuery) {
    return this.link.schools(who, q.q);
  }

  @SignedIn()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post()
  start(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(StartLink)) body: z.output<typeof StartLink>) {
    return this.link.start(schoolCtx(who, req), body);
  }

  @SignedIn()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(201)
  @Post(":id/confirm")
  confirm(@Member() who: SchoolAccess, @Req() req: Request, @Param("id") id: string, @Body(new ZodPipe(ConfirmLink)) body: ConfirmLink) {
    return this.link.confirm(schoolCtx(who, req), id, body.code);
  }
}

@Module({ imports: [NoticesModule], controllers: [LinkChildController], providers: [LinkChildService] })
export class LinkChildModule {}
