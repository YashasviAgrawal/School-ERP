/** One error shape everywhere: { error: { code, message } }. Messages are translatable. */
export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const Errors = {
  unauthenticated: () => new AppError("UNAUTHENTICATED", "Please sign in again.", 401),
  forbidden: (what = "do this") => new AppError("FORBIDDEN", `You don't have permission to ${what}.`, 403),
  notFound: (what = "Item") => new AppError("NOT_FOUND", `${what} not found.`, 404),
  moduleDisabled: (name: string) =>
    new AppError("MODULE_NOT_ENABLED", `The ${name} module is not enabled for this school.`, 403),
  validation: (message: string, details?: unknown) => new AppError("VALIDATION_FAILED", message, 422, details),
  conflict: (code: string, message: string) => new AppError(code, message, 409),
  sessionClosed: () =>
    new AppError("SESSION_CLOSED", "This academic session is closed and read-only.", 409),
  rateLimited: (message = "Too many attempts. Please wait a few minutes and try again.") =>
    new AppError("RATE_LIMITED", message, 429),
};

export function toErrorBody(err: unknown) {
  if (err instanceof AppError) return { status: err.status, body: { error: { code: err.code, message: err.message, details: err.details } } };
  console.error(err);
  return { status: 500, body: { error: { code: "INTERNAL", message: "Something went wrong. Please try again." } } };
}
