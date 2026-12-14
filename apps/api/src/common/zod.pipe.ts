import { type PipeTransform } from "@nestjs/common";
import type { z } from "zod";
import { Errors } from "./errors";

/** Validates a body or query with the same Zod schema the app's form uses (packages/contracts). */
export class ZodPipe<T extends z.ZodTypeAny> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const r = this.schema.safeParse(value);
    if (!r.success) {
      const first = r.error.issues[0];
      const where = first?.path.length ? `${first.path.join(".")}: ` : "";
      throw Errors.validation(`${where}${first?.message ?? "Some fields are missing or invalid."}`, r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
    }
    return r.data;
  }
}
