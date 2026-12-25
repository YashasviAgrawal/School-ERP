import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import type { Request, Response } from "express";
import { APP_HEADERS, parseClientId, type ApiErrorBody } from "@erp/contracts";
import { reportError, whoFrom } from "./error-reports";
import { AppError } from "./errors";
import { hindiError, langOf } from "./speak";

const CODES: Record<number, string> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  405: "METHOD_NOT_ALLOWED",
  409: "CONFLICT",
  413: "TOO_LARGE",
  422: "VALIDATION_FAILED",
  429: "RATE_LIMITED",
};

/**
 * One error shape for every answer: { error: { code, message, details?, requestId } }.
 * The app sends Accept-Language: a phone set to Hindi gets the message in Hindi (common/hindi.ts).
 */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger("Error");

  catch(err: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: string; auth?: Parameters<typeof whoFrom>[0] }>();
    const res = http.getResponse<Response>();
    const requestId = typeof req.id === "string" ? req.id : undefined;
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: ApiErrorBody["error"] = { code: "INTERNAL", message: "Something went wrong on our side. Please try again.", requestId };
    if (err instanceof AppError) {
      status = err.getStatus();
      body = { code: err.code, message: err.message, details: err.details, requestId };
    } else if (err instanceof HttpException) {
      status = err.getStatus();
      const r = err.getResponse();
      const message = typeof r === "string" ? r : ((r as { message?: string | string[] }).message ?? err.message);
      body = { code: CODES[status] ?? "ERROR", message: Array.isArray(message) ? message.join(" ") : message, requestId };
      if (status === HttpStatus.TOO_MANY_REQUESTS) body.message = "Too many requests. Please wait a minute and try again.";
    } else {
      this.log.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
      const route = (req.route as { path?: string } | undefined)?.path;
      const client = req.headers?.[APP_HEADERS.client];
      const named = typeof client === "string" && parseClientId(client) ? client : null;
      reportError(err, { ...whoFrom(req.auth), requestId, route: route ? `${req.method} ${route}` : req.method, client: named });
    }
    if (langOf(req.headers?.["accept-language"]) === "hi") body = hindiError(body);
    res.status(status).json({ error: body } satisfies ApiErrorBody);
  }
}
