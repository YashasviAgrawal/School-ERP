import { Inject, Injectable } from "@nestjs/common";
import {
  type CommitImport,
  type EditImport,
  type ImportKind,
  type ImportListItem,
  type ImportPreview,
  type ImportResult,
  type ImportRow,
  type StartImport,
  todayIn,
} from "@erp/contracts";
import type { Prisma } from "@erp/db";
import { can } from "../auth/access";
import { AppError, Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { FilesService } from "../files/files.service";
import { keyBelongsTo } from "../files/keys";
import { FILE_STORE, type FileStore } from "../files/store";
import { currentSession } from "../academics/academics.service";
import { MAX_IMPORT_ROWS, type RawRow, listWorkbook, mapHeaders, readSheet, templateWorkbook, toRawRows } from "./excel";
import {
  type GivableRole,
  type ImportField,
  STAFF_ALIASES,
  STAFF_FIELDS,
  STAFF_TEMPLATE_EXAMPLE,
  STUDENT_ALIASES,
  STUDENT_FIELDS,
  STUDENT_TEMPLATE_EXAMPLE,
  checkStaffRows,
  checkStudentRows,
  columnsFor,
  summarize,
} from "./import-rules";
import { StaffService } from "./staff.service";
import { StudentsService } from "./students.service";

/** What an import batch keeps: the fields the file had, its columns we left out, and every row. */
type Stored = { fields: string[]; unknownColumns: string[]; rows: ImportRow[] };

const KIND = {
  students: { permission: "students.import", fields: STUDENT_FIELDS, aliases: STUDENT_ALIASES, example: STUDENT_TEMPLATE_EXAMPLE, sheet: "Students" },
  staff: { permission: "staff.manage", fields: STAFF_FIELDS, aliases: STAFF_ALIASES, example: STAFF_TEMPLATE_EXAMPLE, sheet: "Staff" },
} as const;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Excel import of students and staff: the template, the checked preview
 * (kept as an import batch), fixing rows in place, the import itself in one
 * transaction (all ready rows or none), and an error report to fix offline.
 */
@Injectable()
export class ImportService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILE_STORE) private readonly store: FileStore,
    private readonly files: FilesService,
    private readonly students: StudentsService,
    private readonly staff: StaffService,
  ) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>, timeoutMs?: number) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId, timeoutMs });
  }

  private allow(c: SchoolCtx, kind: ImportKind) {
    if (!can(c.who, KIND[kind].permission)) throw Errors.forbidden(kind === "students" ? "import students" : "import staff");
  }

  private kinds(c: SchoolCtx) {
    return (Object.keys(KIND) as ImportKind[]).filter((k) => can(c.who, KIND[k].permission));
  }

  private today(tx: Tx, schoolId: string) {
    return tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true, name: true } });
  }

  /** The staff roles, and whether this person may give each (the same rule as adding one person). */
  private async roles(tx: Tx, c: SchoolCtx): Promise<GivableRole[]> {
    const rows = await tx.role.findMany({ where: { schoolId: c.who.schoolId, audience: "staff" }, include: { permissions: true }, orderBy: { name: "asc" } });
    const manager = can(c.who, "roles.manage");
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      key: r.key,
      mayGive:
        manager ||
        r.permissions.every((g) => {
          const mine = c.who.permissions[g.permission as keyof typeof c.who.permissions];
          return mine && !(g.scope === "all" && mine === "assigned");
        }),
    }));
  }

  private async check(tx: Tx, c: SchoolCtx, kind: ImportKind, rows: RawRow[]) {
    const school = await this.today(tx, c.who.schoolId);
    const today = todayIn(school.timezone);
    if (kind === "students") {
      const year = await currentSession(tx, c.who.schoolId);
      return { year, checked: await checkStudentRows(tx, c.who.schoolId, year, today, rows) };
    }
    return { year: null, checked: await checkStaffRows(tx, c.who.schoolId, await this.roles(tx, c), today, rows) };
  }

  private async find(tx: Tx, c: SchoolCtx, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Import");
    const b = await tx.importBatch.findFirst({ where: { id, schoolId: c.who.schoolId } });
    if (!b || !this.kinds(c).includes(b.kind)) throw Errors.notFound("Import");
    return b;
  }

  private async names(tx: Tx, ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    const users = list.length ? await tx.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } }) : [];
    return new Map(users.map((u) => [u.id, u.name]));
  }

  private item(b: Prisma.ImportBatchGetPayload<object>, names: Map<string, string>): ImportListItem {
    return {
      id: b.id,
      kind: b.kind,
      fileName: b.fileName,
      status: b.status as ImportListItem["status"],
      totalRows: b.totalRows,
      validRows: b.validRows,
      createdBy: b.createdBy ? (names.get(b.createdBy) ?? null) : null,
      createdAt: b.createdAt.toISOString(),
      committedAt: b.committedAt?.toISOString() ?? null,
      result: (b.result as ImportResult | null) ?? null,
    };
  }

  private async preview(tx: Tx, c: SchoolCtx, b: Prisma.ImportBatchGetPayload<object>): Promise<ImportPreview> {
    const stored = b.rows as unknown as Stored;
    const year = b.kind === "students" ? await currentSession(tx, c.who.schoolId) : null;
    return {
      ...this.item(b, await this.names(tx, [b.createdBy])),
      columns: columnsFor(b.kind, stored.fields).map((f) => ({ key: f.key, header: f.header.replace(/\*$/, ""), required: Boolean(f.required) })),
      unknownColumns: stored.unknownColumns,
      sessionName: year?.name ?? null,
      summary: summarize(stored.rows),
      rows: stored.rows,
    };
  }

  /* ------------------------------------------------------------ template */

  async template(c: SchoolCtx, kind: ImportKind) {
    this.allow(c, kind);
    const { school, classes } = await this.run(c, async (tx) => {
      const school = await this.today(tx, c.who.schoolId);
      if (kind === "staff") return { school, classes: [] };
      const year = await currentSession(tx, c.who.schoolId);
      const classes = await tx.schoolClass.findMany({
        where: { schoolId: c.who.schoolId, sessionId: year.id },
        orderBy: { position: "asc" },
        select: { name: true },
      });
      return { school, classes: classes.map((x) => x.name) };
    });
    const k = KIND[kind];
    const instructions =
      kind === "students"
        ? [
            "Fill in one student per row on the Students sheet. Columns marked * are needed; the rest can be left blank and added later.",
            "Delete the grey example row before uploading. It is refused if left in.",
            `Class: as named in Classes${classes.length ? ` (${classes.join(", ")})` : ""}. "6", "Class 6", "VI" and "6A" all work.`,
            "Give at least one parent's mobile number. Parents sign in to the app with it; brothers and sisters with the same number share one sign-in.",
            "Dates as DD/MM/YYYY. Leave Admission No blank to number students automatically.",
            "After uploading you'll see every row checked before anything is saved.",
          ]
        : [
            "Fill in one member of staff per row on the Staff sheet. Columns marked * are needed.",
            "Delete the grey example row before uploading. It is refused if left in.",
            "Mobile: they sign in to the app with it. Role: a staff role from Roles; blank gives Teacher.",
            "Dates as DD/MM/YYYY. After uploading you'll see every row checked before anything is saved.",
          ];
    const data = await templateWorkbook({
      sheet: k.sheet,
      columns: k.fields.map((f) => ({ ...f, list: f.key === "className" && classes.length ? classes : f.list })),
      example: k.example,
      instructions,
      school: school.name,
    });
    return { data, fileName: `${kind}-import-template.xlsx` };
  }

  /* ------------------------------------------------------------- preview */

  async start(c: SchoolCtx, input: StartImport): Promise<ImportPreview> {
    this.allow(c, input.kind);
    // another school's file is "not found", like any of its records
    if (!keyBelongsTo(input.key, c.who.schoolId) || !input.key.includes("/import/")) throw Errors.notFound("File");
    const fileName = input.name ?? `import.${input.key.split(".").pop()}`;
    // record the upload first: it checks the key is this school's and the bytes are there
    const file = await this.run(
      c,
      async (tx) =>
        (await tx.file.findFirst({ where: { schoolId: c.who.schoolId, key: input.key, purpose: "import", deletedAt: null } })) ??
        this.files.confirmUpload(tx, c.who.schoolId, { ...input, purpose: "import", uploadedBy: c.who.userId }),
    );
    const data = await streamToBuffer(await this.store.read(file.key));
    const sheet = await readSheet(data, /\.csv$/i.test(file.key) ? "file.csv" : "file.xlsx");
    const k = KIND[input.kind];
    const { index, unknown } = mapHeaders(sheet.headers, k.aliases);
    const missing = k.fields.filter(
      (f) =>
        f.required &&
        index[f.key] === undefined &&
        !(f.key === "name" && index.firstName !== undefined) &&
        !(f.key === "className" && index.classSection !== undefined),
    );
    if (missing.length)
      throw Errors.validation(
        `The file has no ${missing.map((f) => `"${f.header.replace(/\*$/, "")}"`).join(" or ")} column. Start from the template, or rename your column to match it.`,
      );
    const raw = toRawRows(sheet, index);
    return this.run(
      c,
      async (tx) => {
        const { checked } = await this.check(tx, c, input.kind, raw);
        const rows = checked.map(({ parsed: _, ...r }) => r);
        const b = await tx.importBatch.create({
          data: {
            schoolId: c.who.schoolId,
            kind: input.kind,
            fileName: fileName.slice(0, 200),
            totalRows: rows.length,
            validRows: rows.filter((r) => !r.errors.length).length,
            rows: { fields: Object.keys(index), unknownColumns: unknown, rows } satisfies Stored as unknown as Prisma.InputJsonValue,
            createdBy: c.who.userId,
          },
        });
        return this.preview(tx, c, b);
      },
      60_000,
    );
  }

  list(c: SchoolCtx): Promise<ImportListItem[]> {
    return this.run(c, async (tx) => {
      const kinds = this.kinds(c);
      const rows = await tx.importBatch.findMany({ where: { schoolId: c.who.schoolId, kind: { in: kinds } }, orderBy: { createdAt: "desc" }, take: 30 });
      const names = await this.names(
        tx,
        rows.map((r) => r.createdBy),
      );
      return rows.map((r) => this.item(r, names));
    });
  }

  get(c: SchoolCtx, id: string): Promise<ImportPreview> {
    return this.run(c, async (tx) => this.preview(tx, c, await this.find(tx, c, id)));
  }

  /** Fix rows in place or drop them; every row is checked again (a fix can clear another row's "same as row 4"). */
  edit(c: SchoolCtx, id: string, input: EditImport): Promise<ImportPreview> {
    return this.run(
      c,
      async (tx) => {
        const b = await this.open(tx, c, id);
        const stored = b.rows as unknown as Stored;
        const byLine = new Map(stored.rows.map((r) => [r.line, r]));
        const fields = new Set([...KIND[b.kind].fields.map((f) => f.key), ...Object.keys(KIND[b.kind].aliases)]);
        const removed = new Set<number>();
        for (const e of input.rows) {
          const r = byLine.get(e.line);
          if (!r) throw Errors.validation(`There's no row ${e.line} in this import.`);
          if (e.remove) removed.add(e.line);
          else if (e.values)
            r.values = Object.fromEntries(
              Object.entries(e.values)
                .filter(([k]) => fields.has(k))
                .map(([k, v]) => [k, v.trim()]),
            );
        }
        const raw = stored.rows.filter((r) => !removed.has(r.line)).map((r) => ({ line: r.line, values: r.values }));
        if (!raw.length) throw Errors.validation("That would leave no rows. Discard the import instead.");
        const { checked } = await this.check(tx, c, b.kind, raw);
        const rows = checked.map(({ parsed: _, ...r }) => r);
        const saved = await tx.importBatch.update({
          where: { id: b.id },
          data: {
            rows: { ...stored, rows } satisfies Stored as unknown as Prisma.InputJsonValue,
            totalRows: rows.length,
            validRows: rows.filter((r) => !r.errors.length).length,
          },
        });
        return this.preview(tx, c, saved);
      },
      60_000,
    );
  }

  private async open(tx: Tx, c: SchoolCtx, id: string) {
    const b = await this.find(tx, c, id);
    this.allow(c, b.kind);
    if (b.status === "committed") throw Errors.conflict("IMPORT_DONE", "This file has already been imported.");
    if (b.status === "discarded") throw Errors.conflict("IMPORT_DISCARDED", "This import was discarded. Upload the file again.");
    return b;
  }

  discard(c: SchoolCtx, id: string): Promise<ImportPreview> {
    return this.run(c, async (tx) => {
      const b = await this.open(tx, c, id);
      return this.preview(tx, c, await tx.importBatch.update({ where: { id: b.id }, data: { status: "discarded" } }));
    });
  }

  /* -------------------------------------------------------------- import */

  /**
   * Import the ready rows in one transaction: checked again first, then
   * admitted (or added) one by one with the same rules as the forms. One
   * audit entry for the import says what came in.
   */
  commit(c: SchoolCtx, id: string, input: { skipErrors: CommitImport["skipErrors"] }): Promise<ImportPreview> {
    return this.run(
      c,
      async (tx) => {
        const b = await this.open(tx, c, id);
        // one import of a batch at a time: a double click waits here, then finds it committed
        await tx.$queryRaw`SELECT id FROM import_batches WHERE id = ${b.id}::uuid FOR UPDATE`;
        const fresh = await this.open(tx, c, id);
        const stored = fresh.rows as unknown as Stored;
        const { year, checked } = await this.check(
          tx,
          c,
          fresh.kind,
          stored.rows.map((r) => ({ line: r.line, values: r.values })),
        );
        const bad = checked.filter((r) => !r.parsed);
        if (bad.length && !input.skipErrors)
          throw new AppError(
            "IMPORT_HAS_ERRORS",
            `${plural(bad.length, "row has", "rows have")} problems. Fix ${bad.length === 1 ? "it" : "them"}, or import the rest and leave ${bad.length === 1 ? "it" : "them"} out.`,
            422,
          );
        const good = checked.filter((r) => r.parsed);
        if (!good.length) throw Errors.validation("No rows are ready to import.");

        let result: ImportResult;
        if (fresh.kind === "students") {
          if (year!.status === "closed") throw Errors.conflict("YEAR_CLOSED", `${year!.name} is closed.`);
          // rows with a roll number first, so automatic numbers follow the given ones
          const rows = good
            .map((r) => r.parsed as Extract<(typeof checked)[number]["parsed"], { sectionLabel: string }>)
            .sort((a, b) => (a.rollNo == null ? 1 : 0) - (b.rollNo == null ? 1 : 0) || (a.rollNo ?? 0) - (b.rollNo ?? 0));
          let newAccounts = 0;
          const logins = new Set<string>();
          const sections = new Set<string>();
          for (const p of rows) {
            const { sectionLabel: _, ...admission } = p;
            const r = await this.students.admitIn(tx, c, admission, { audit: false });
            newAccounts += r.newAccounts;
            for (const g of p.guardians) logins.add(g.phone);
            sections.add(r.sectionId);
          }
          result = { imported: rows.length, skipped: bad.length, newAccounts, parentLogins: logins.size, sections: sections.size };
        } else {
          let newAccounts = 0;
          for (const r of good) {
            const { roleName: _, ...p } = r.parsed as Extract<(typeof checked)[number]["parsed"], { roleName: string }>;
            const added = await this.staff.addIn(tx, c, p, { audit: false });
            if (!added.existingPerson) newAccounts++;
          }
          result = { imported: good.length, skipped: bad.length, newAccounts, parentLogins: null, sections: null };
        }
        const saved = await tx.importBatch.update({
          where: { id: fresh.id },
          data: { status: "committed", committedAt: new Date(), result: result as unknown as Prisma.InputJsonValue, validRows: good.length },
        });
        await auditBy(tx, c, {
          action: fresh.kind === "students" ? "student.import" : "staff.import",
          entity: "import",
          entityId: fresh.id,
          subject: fresh.fileName,
          after: { ...result, year: year?.name ?? null },
        });
        return this.preview(tx, c, saved);
      },
      5 * 60_000,
    );
  }

  /* -------------------------------------------------------- error report */

  /** The rows that need fixing as a workbook: the file's columns and a Problems column, to fix offline and upload again. */
  async errorReport(c: SchoolCtx, id: string) {
    const b = await this.run(c, (tx) => this.find(tx, c, id));
    const stored = b.rows as unknown as Stored;
    const fields: ImportField[] = columnsFor(b.kind, stored.fields);
    // rows that won't import first, then the ones with a warning
    const rows = [...stored.rows.filter((r) => r.errors.length), ...stored.rows.filter((r) => !r.errors.length && r.warnings.length)];
    const all: ImportField[] = [...KIND[b.kind].fields, ...fields];
    const label = (key: string | null) => all.find((f) => f.key === key)?.header.replace(/\*$/, "") ?? null;
    const describe = (r: ImportRow) =>
      [
        ...r.errors.map((e) => `${label(e.field) ? `${label(e.field)}: ` : ""}${e.message}`),
        ...r.warnings.map((w) => `(${label(w.field) ?? "Note"}) ${w.message}`),
      ].join("\n");
    const data = await listWorkbook({
      sheet: "Rows to fix",
      columns: [{ header: "Row", width: 6, type: "number" }, { header: "Problems", width: 60 }, ...fields.map((f) => ({ header: f.header, width: f.width }))],
      rows: rows.map((r) => [r.line, describe(r), ...fields.map((f) => r.values[f.key] ?? "")]),
      note: rows.length ? "Fix these rows, delete the Row and Problems columns, and upload the file again." : "Every row is ready to import.",
    });
    return { data, fileName: `${b.kind}-import-problems.xlsx` };
  }
}

async function streamToBuffer(stream: NodeJS.ReadableStream) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buf.length;
    if (size > 10 * 1024 * 1024) throw Errors.validation("The file is too large. The limit is 10 MB.");
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export { MAX_IMPORT_ROWS };
