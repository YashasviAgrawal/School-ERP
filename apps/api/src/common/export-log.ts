import { type CallHandler, type ExecutionContext, Inject, Injectable, type NestInterceptor, SetMetadata, StreamableFile } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { from, mergeMap, type Observable } from "rxjs";
import { EXPORT_LISTS, type ExportList } from "@erp/contracts";
import type { SchoolAccess } from "../auth/access";
import { DB, type Db } from "../db/db.module";
import { disposition } from "../files/store";
import { XLSX, rowsIn } from "../people/excel";
import { auditBy, schoolCtx } from "./school-ctx";

/*
 * Every list the school downloads as Excel is written to its audit log (the
 * design: "Audit log for logins, data exports, ..."): which list, the filters,
 * the file and how many rows. A route says which list it is with @Exported;
 * the entry is written once the file is ready, and a download whose entry
 * can't be written fails rather than go unrecorded.
 */

const EXPORTED = "erp:exported";
/** This route downloads a list as Excel: record it in the audit log. */
export const Exported = (list: ExportList) => SetMetadata(EXPORTED, list);

const files = new WeakMap<StreamableFile, { fileName: string; rows: number | null }>();

/** An Excel download, ready to send (and to record). */
export function xlsxFile(f: { data: Buffer; fileName: string }) {
  const file = new StreamableFile(f.data, { type: XLSX, disposition: disposition(f.fileName), length: f.data.length });
  files.set(file, { fileName: f.fileName, rows: rowsIn(f.data) });
  return file;
}

/** Filters as the person chose them; ids are left out (the file's name says which class or section). */
export function exportFilters(query: unknown): Record<string, unknown> | undefined {
  if (!query || typeof query !== "object") return undefined;
  const ids = (query as Record<string, unknown>).ids;
  const picked = Array.isArray(ids) ? ids.length : typeof ids === "string" && ids ? ids.split(",").length : 0;
  const kept: [string, unknown][] = Object.entries(query as Record<string, unknown>).filter(
    ([k, v]) => !/Ids?$/.test(k) && k !== "ids" && v !== undefined && v !== null && v !== "" && (typeof v !== "object" || Array.isArray(v)),
  );
  if (picked) kept.push(["picked", picked]);
  return kept.length ? Object.fromEntries(kept) : undefined;
}

@Injectable()
export class ExportLogInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    @Inject(DB) private readonly db: Db,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const list = this.reflector.get<ExportList | undefined>(EXPORTED, context.getHandler());
    if (!list) return next.handle();
    const req = context.switchToHttp().getRequest<Request & { auth?: SchoolAccess | { kind: string } }>();
    return next.handle().pipe(
      mergeMap((out) =>
        from(
          (async () => {
            const auth = req.auth;
            if (!(out instanceof StreamableFile) || auth?.kind !== "school") return out;
            const who = auth as SchoolAccess;
            const file = files.get(out);
            const c = schoolCtx(who, req);
            await this.db.school(who.schoolId, (tx) =>
              auditBy(tx, c, {
                action: "data.export",
                entity: "export",
                subject: EXPORT_LISTS[list],
                after: { list: EXPORT_LISTS[list], file: file?.fileName ?? null, rows: file?.rows ?? null, filters: exportFilters(req.query) ?? null },
              }),
            );
            return out;
          })(),
        ),
      ),
    );
  }
}
