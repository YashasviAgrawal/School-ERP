import { Controller, Get, Req } from "@nestjs/common";
import type { Request } from "express";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission } from "../auth/decorators";
import { schoolCtx } from "../common/school-ctx";
import { SetupService } from "./setup.service";

/** The dashboard's set-up checklist, for the people who set the school up. */
@Controller("school")
export class SetupController {
  constructor(private readonly setup: SetupService) {}

  @Permission("academics.manage", "settings.manage")
  @Get("setup")
  checklist(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.setup.checklist(schoolCtx(who, req));
  }
}
