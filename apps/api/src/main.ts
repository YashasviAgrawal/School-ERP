import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { configureApp, useLogger } from "./bootstrap";
import { env } from "./config/env";

async function main() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true, rawBody: true });
  useLogger(app);
  configureApp(app);
  await app.listen(env().PORT);
}

void main();
