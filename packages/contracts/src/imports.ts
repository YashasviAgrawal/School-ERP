import { z } from "zod";
import { AttachFile } from "./people";

/*
 * Excel import: download the template, fill it in, upload it, see every row
 * checked against the school (problems marked on the cell they belong to),
 * fix rows in place or skip them, then import in one go. Nothing is saved
 * until the import; the preview is kept so the office can come back to it.
 */

export const ImportKind = z.enum(["students", "staff"]);
export type ImportKind = z.infer<typeof ImportKind>;
export const IMPORT_KIND_LABEL: Record<ImportKind, string> = { students: "Students", staff: "Staff" };

export const ImportStatus = z.enum(["previewed", "committed", "discarded"]);
export type ImportStatus = z.infer<typeof ImportStatus>;

export const ImportIssue = z.object({ field: z.string().nullable(), message: z.string() });
export type ImportIssue = z.infer<typeof ImportIssue>;

export const ImportRow = z.object({
  /** the row number in the file, as the office sees it in Excel */
  line: z.number().int(),
  values: z.record(z.string(), z.string()),
  /** a row with errors is not imported */
  errors: z.array(ImportIssue),
  /** imported, with what the warning says (e.g. a blood group left blank) */
  warnings: z.array(ImportIssue),
  /** good to know: "Sibling of Riya Gupta (4 A): same father login" */
  notes: z.array(z.string()),
});
export type ImportRow = z.infer<typeof ImportRow>;

export const ImportSummary = z.object({
  total: z.number().int(),
  ready: z.number().int(),
  withErrors: z.number().int(),
  withWarnings: z.number().int(),
  siblings: z.number().int(),
});
export type ImportSummary = z.infer<typeof ImportSummary>;

export const ImportResult = z.object({
  imported: z.number().int(),
  skipped: z.number().int(),
  /** new sign-in accounts made (parents for students, staff for staff) */
  newAccounts: z.number().int(),
  /** parent sign-ins the imported students share (siblings share one) */
  parentLogins: z.number().int().nullable(),
  sections: z.number().int().nullable(),
});
export type ImportResult = z.infer<typeof ImportResult>;

export const ImportColumn = z.object({ key: z.string(), header: z.string(), required: z.boolean() });
export type ImportColumn = z.infer<typeof ImportColumn>;

export const ImportListItem = z.object({
  id: z.uuid(),
  kind: ImportKind,
  fileName: z.string(),
  status: ImportStatus,
  totalRows: z.number().int(),
  validRows: z.number().int(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
  committedAt: z.string().nullable(),
  result: ImportResult.nullable(),
});
export type ImportListItem = z.infer<typeof ImportListItem>;

export const ImportPreview = ImportListItem.extend({
  /** the template's columns, in order; the file's own headers were matched to them */
  columns: z.array(ImportColumn),
  /** columns in the file we didn't recognise (left out) */
  unknownColumns: z.array(z.string()),
  /** the year the students go into */
  sessionName: z.string().nullable(),
  summary: ImportSummary,
  rows: z.array(ImportRow),
});
export type ImportPreview = z.infer<typeof ImportPreview>;

/** An uploaded file (purpose "import") to read and check. */
export const StartImport = AttachFile.extend({ kind: ImportKind });
export type StartImport = z.infer<typeof StartImport>;

/** Fix rows in place (the whole row's values) or drop them; every row is checked again. */
export const EditImport = z.object({
  rows: z
    .array(z.object({ line: z.number().int().min(1), values: z.record(z.string(), z.string().max(300)).optional(), remove: z.literal(true).optional() }))
    .min(1)
    .max(2000),
});
export type EditImport = z.infer<typeof EditImport>;

export const CommitImport = z.object({
  /** import the good rows and leave the rest; without it, any row with errors stops the import */
  skipErrors: z.boolean().default(false),
});
export type CommitImport = z.input<typeof CommitImport>;
