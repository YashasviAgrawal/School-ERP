import type { INestApplication } from "@nestjs/common";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { env } from "./config/env";
import { EXPOSED_HEADERS, versionHeaders } from "./common/versions";

/** Everything main.ts and the tests share: the /api/v2 prefix, security headers, cookies, a retiring version's headers, CORS. */
export function configureApp(app: INestApplication) {
  app.setGlobalPrefix("api/v2");
  // behind Nginx: take the client's address from X-Forwarded-For when the hop is a private-network proxy
  (app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void }).set("trust proxy", "loopback, linklocal, uniquelocal");
  app.use(helmet());
  app.use(cookieParser());
  app.use(versionHeaders());
  app.enableCors({ origin: env().WEB_ORIGINS, credentials: true, exposedHeaders: EXPOSED_HEADERS });
  app.enableShutdownHooks();
  return app;
}

export function useLogger(app: INestApplication) {
  app.useLogger(app.get(Logger));
}
