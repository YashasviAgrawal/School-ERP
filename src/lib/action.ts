/** Server actions return this instead of throwing, so forms can show friendly messages. */
export type ActionError = { code: string; message: string; details?: unknown };
export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: ActionError };

export const ok = <T>(data: T): ActionResult<T> => ({ ok: true, data });
