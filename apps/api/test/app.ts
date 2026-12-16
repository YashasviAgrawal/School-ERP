import "reflect-metadata";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/bootstrap";

/** The real app (all modules) on an in-process HTTP server. */
export async function startApp(): Promise<INestApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = configureApp(mod.createNestApplication({ logger: false, rawBody: true }));
  await app.init();
  return app;
}

type Layer = { route?: { path: string; methods?: Record<string, boolean>; stack?: { method?: string }[] }; handle?: { stack?: Layer[] } };

/** Every "METHOD /path" the app answers, read from Express's router. */
export function listRoutes(app: INestApplication): string[] {
  const express = app.getHttpAdapter().getInstance() as { router?: { stack: Layer[] }; _router?: { stack: Layer[] } };
  const stack = (express.router ?? express._router)?.stack ?? [];
  const out = new Set<string>();
  const walk = (layers: Layer[]) => {
    for (const l of layers) {
      // Nest's own catch-all under the prefix (answers 404 for unknown paths)
      if (l.route && /\{\/\*\w+\}$/.test(l.route.path) && l.route.path.replace(/\{\/\*\w+\}$/, "") === "/api/v2") continue;
      if (l.route) {
        const methods = l.route.methods ? Object.keys(l.route.methods).filter((m) => l.route!.methods![m]) : (l.route.stack ?? []).map((s) => s.method ?? "");
        for (const m of methods) if (m && m !== "_all") out.add(`${m.toUpperCase()} ${l.route.path}`);
      } else if (l.handle?.stack) walk(l.handle.stack);
    }
  };
  walk(stack);
  return [...out].sort();
}
