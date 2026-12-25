import { Body, Controller, Delete, Get, HttpCode, Module, Post, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { LogoConfirm, LogoUpload, UpdateSchoolProfile } from "@erp/contracts";
import type { z } from "zod";
import type { SchoolAccess } from "../auth/access";
import { Member, Permission } from "../auth/decorators";
import { schoolCtx } from "../common/school-ctx";
import { ZodPipe } from "../common/zod.pipe";
import { SchoolProfileService } from "./school-profile.service";
import { SetupController } from "./setup.controller";
import { SetupService } from "./setup.service";

/** Settings > School profile. Every route acts on the token's own school; none takes a school id. */
@Controller("school")
export class SchoolProfileController {
  constructor(private readonly profile: SchoolProfileService) {}

  @Permission("settings.manage")
  @Get("profile")
  view(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.profile.profile(schoolCtx(who, req));
  }

  @Permission("settings.manage")
  @Put("profile")
  update(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(UpdateSchoolProfile)) body: z.output<typeof UpdateSchoolProfile>) {
    return this.profile.update(schoolCtx(who, req), body);
  }

  /* the logo: a signed upload straight to the file store, then confirm */
  @Permission("settings.manage")
  @Post("logo/upload")
  @HttpCode(200)
  logoUpload(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(LogoUpload)) body: z.output<typeof LogoUpload>) {
    return this.profile.logoUpload(schoolCtx(who, req), body);
  }

  @Permission("settings.manage")
  @Put("logo")
  setLogo(@Member() who: SchoolAccess, @Req() req: Request, @Body(new ZodPipe(LogoConfirm)) body: z.output<typeof LogoConfirm>) {
    return this.profile.setLogo(schoolCtx(who, req), body);
  }

  @Permission("settings.manage")
  @Delete("logo")
  removeLogo(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.profile.removeLogo(schoolCtx(who, req));
  }
}

@Module({
  controllers: [SchoolProfileController, SetupController],
  providers: [SchoolProfileService, SetupService],
})
export class SchoolProfileModule {}
