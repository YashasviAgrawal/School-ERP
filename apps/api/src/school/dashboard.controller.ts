import { Controller, Get, Module, Req } from "@nestjs/common";
import type { Request } from "express";
import type { SchoolAccess } from "../auth/access";
import { Member, SignedIn } from "../auth/decorators";
import { AttendanceModule } from "../attendance/attendance.controller";
import { CalendarModule } from "../calendar/calendar.controller";
import { schoolCtx } from "../common/school-ctx";
import { CoverModule } from "../cover/cover.controller";
import { FeesModule } from "../fees/fees.controller";
import { NoticesModule } from "../notices/notices.controller";
import { RequestsModule } from "../requests/requests.controller";
import { DashboardService } from "./dashboard.service";

/** The admin panel's first screen. Any member of staff may open it; each block shows only what their role opens. */
@Controller("dashboard")
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @SignedIn("staff")
  @Get()
  view(@Member() who: SchoolAccess, @Req() req: Request) {
    return this.dashboard.view(schoolCtx(who, req));
  }
}

@Module({
  imports: [AttendanceModule, RequestsModule, NoticesModule, CalendarModule, CoverModule, FeesModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
