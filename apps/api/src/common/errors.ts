import { HttpException, HttpStatus } from "@nestjs/common";

/** An error the API can explain: a stable code, a sentence for people, an HTTP status. */
export class AppError extends HttpException {
  constructor(
    readonly code: string,
    message: string,
    status: number,
    readonly details?: unknown,
  ) {
    super({ code, message, details }, status);
  }
}

export const Errors = {
  unauthenticated: () => new AppError("UNAUTHENTICATED", "Please sign in again.", HttpStatus.UNAUTHORIZED),
  forbidden: (what = "do this") => new AppError("FORBIDDEN", `You don't have permission to ${what}.`, HttpStatus.FORBIDDEN),
  /** Also the answer for another school's record, so ids can't be probed (Lock 1). */
  notFound: (what = "Item") => new AppError("NOT_FOUND", `${what} not found.`, HttpStatus.NOT_FOUND),
  validation: (message: string, details?: unknown) => new AppError("VALIDATION_FAILED", message, HttpStatus.UNPROCESSABLE_ENTITY, details),
  conflict: (code: string, message: string) => new AppError(code, message, HttpStatus.CONFLICT),
  moduleOff: (name: string) => new AppError("MODULE_DISABLED", `${name} isn't part of your school's plan.`, HttpStatus.FORBIDDEN),
  rateLimited: (message = "Too many attempts. Please wait a few minutes and try again.") => new AppError("RATE_LIMITED", message, HttpStatus.TOO_MANY_REQUESTS),
};
