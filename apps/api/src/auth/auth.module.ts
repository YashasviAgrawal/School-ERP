import { Global, Module } from "@nestjs/common";
import { AccessService } from "./access";
import { AppClientsService } from "./app-clients";
import { AuthController, PlatformAuthController } from "./auth.controller";
import { AuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { SignInLimits } from "./limits";
import { SessionService } from "./sessions";

@Global()
@Module({
  controllers: [AuthController, PlatformAuthController],
  providers: [AccessService, AppClientsService, AuthService, SessionService, SignInLimits, AuthGuard],
  exports: [AccessService, AppClientsService, AuthService, SessionService, SignInLimits, AuthGuard],
})
export class AuthModule {}
