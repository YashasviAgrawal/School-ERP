import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { classes, sections } from "@/server/core/academics/schema";
import { students } from "@/server/core/people/schema";
import { photoSrc } from "@/server/core/files";
import { duesFor, type StudentDues } from "./dues";
import { collectionSummary, listReceipts } from "./collect";
import { onlinePaymentOn } from "./gateway";
import { listStructures } from "./setup";

/** The fee overview: money in today and this month, what is still due, and each class's progress. */
export async function overview(tx: Tx, schoolId: string, sessionId: string, today: string) {
  const month = today.slice(0, 7);
  const [all, day, mon, recent, structures, online] = await Promise.all([
    duesFor(tx, schoolId, sessionId, { asOf: today }),
    collectionSummary(tx, schoolId, today, today),
    collectionSummary(tx, schoolId, `${month}-01`, today),
    listReceipts(tx, schoolId, {}, 8),
    listStructures(tx, schoolId, sessionId),
    onlinePaymentOn(tx, schoolId),
  ]);
  const byClass = new Map<string, { classId: string; className: string; students: number; payable: number; paid: number; due: number; overdue: number }>();
  let overdueStudents = 0;
  for (const d of all.values()) {
    if (d.structure !== "published" || !d.classId) continue;
    const c = byClass.get(d.classId) ?? { classId: d.classId, className: d.className ?? "", students: 0, payable: 0, paid: 0, due: 0, overdue: 0 };
    c.students++;
    c.payable += d.totals.payable;
    c.paid += Math.min(d.totals.paid, d.totals.payable);
    c.due += d.totals.due;
    c.overdue += d.totals.overdue;
    byClass.set(d.classId, c);
    if (d.totals.overdue > 0) overdueStudents++;
  }
  const order = new Map(structures.map((s, i) => [s.classId, i]));
  const classRows = [...byClass.values()].sort((a, b) => (order.get(a.classId) ?? 0) - (order.get(b.classId) ?? 0));
  return {
    today: day,
    month: mon,
    recent,
    classes: classRows,
    totals: {
      payable: classRows.reduce((s, c) => s + c.payable, 0),
      paid: classRows.reduce((s, c) => s + c.paid, 0),
      due: classRows.reduce((s, c) => s + c.due, 0),
      overdue: classRows.reduce((s, c) => s + c.overdue, 0),
      overdueStudents,
    },
    structures: { published: structures.filter((s) => s.structure?.status === "published").length, any: structures.filter((s) => s.structure).length, classes: structures.length },
    online,
  };
}

export type DuesView = "overdue" | "due" | "all";

export type DuesRow = {
  id: string;
  name: string;
  admissionNo: string;
  photoUrl: string | null;
  classLabel: string | null;
  classId: string | null;
  payable: number;
  paid: number;
  due: number;
  overdue: number;
  fine: number;
  concession: number;
  next: { name: string; dueDate: string } | null;
  status: "paid" | "due" | "overdue" | "none";
};

/** Every student with their fee position, for the dues list and its Excel export. */
export async function duesList(tx: Tx, schoolId: string, sessionId: string, f: { classId?: string; sectionId?: string; view: DuesView; q?: string }, today: string) {
  const all = await duesFor(tx, schoolId, sessionId, { classId: f.classId, sectionId: f.sectionId, asOf: today });
  const ids = [...all.keys()];
  const people = ids.length
    ? await tx.select({ id: students.id, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, photoUrl: students.photoUrl }).from(students).where(and(inArray(students.id, ids), isNull(students.deletedAt)))
    : [];
  const q = f.q?.trim().toLowerCase();
  const rows: DuesRow[] = [];
  for (const p of people) {
    const d = all.get(p.id)!;
    const name = [p.firstName, p.lastName].filter(Boolean).join(" ");
    if (q && !name.toLowerCase().includes(q) && !p.admissionNo.toLowerCase().includes(q)) continue;
    const row = toRow(p.id, name, p.admissionNo, photoSrc(p.photoUrl), d);
    if (f.view === "overdue" && row.overdue <= 0) continue;
    if (f.view === "due" && row.due <= 0) continue;
    rows.push(row);
  }
  return rows.sort((a, b) => b.overdue - a.overdue || b.due - a.due || (a.classLabel ?? "").localeCompare(b.classLabel ?? "") || a.name.localeCompare(b.name));
}

function toRow(id: string, name: string, admissionNo: string, photoUrl: string | null, d: StudentDues): DuesRow {
  const published = d.structure === "published";
  return {
    id,
    name,
    admissionNo,
    photoUrl,
    classLabel: d.sectionLabel,
    classId: d.classId,
    payable: d.totals.payable,
    paid: d.totals.paid,
    due: d.totals.due,
    overdue: d.totals.overdue,
    fine: d.totals.fineOwed,
    concession: d.totals.concession,
    next: d.next ? { name: d.next.name, dueDate: d.next.dueDate } : null,
    status: !published ? "none" : d.totals.overdue > 0 ? "overdue" : d.totals.due > 0 ? "due" : "paid",
  };
}

/** Classes and sections of the session, for the filters. */
export async function classFilters(tx: Tx, schoolId: string, sessionId: string) {
  const rows = await tx
    .select({ sectionId: sections.id, section: sections.name, classId: classes.id, className: classes.name, order: classes.displayOrder })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId)))
    .orderBy(asc(classes.displayOrder), asc(classes.name), asc(sections.name));
  const out: { classId: string; className: string; sections: { id: string; name: string }[] }[] = [];
  for (const r of rows) {
    let c = out.find((x) => x.classId === r.classId);
    if (!c) out.push((c = { classId: r.classId, className: r.className, sections: [] }));
    c.sections.push({ id: r.sectionId, name: `${r.className}-${r.section}` });
  }
  return out;
}
