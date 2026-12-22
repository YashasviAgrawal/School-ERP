import type { MyClass } from "@erp/contracts";

/** One section a teacher teaches: class teacher or not, the subjects they take there, its size. */
export type ClassCard = { sectionId: string; label: string; classTeacher: boolean; subjects: { id: string; name: string }[]; students: number };

/** The rows from /academics/my-classes (one per assignment) as one card per section, class teacher's sections first. */
export function classCards(rows: MyClass[]): ClassCard[] {
  const by = new Map<string, ClassCard>();
  for (const r of rows) {
    const card = by.get(r.sectionId) ?? { sectionId: r.sectionId, label: r.label, classTeacher: false, subjects: [], students: r.students };
    if (r.kind === "class_teacher") card.classTeacher = true;
    if (r.subject && !card.subjects.some((s) => s.id === r.subject!.id)) card.subjects.push(r.subject);
    by.set(r.sectionId, card);
  }
  return [...by.values()].sort((a, b) => Number(b.classTeacher) - Number(a.classTeacher) || a.label.localeCompare(b.label, "en", { numeric: true }));
}
