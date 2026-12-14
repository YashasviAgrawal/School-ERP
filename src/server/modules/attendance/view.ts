import type { RegisterView } from "@/components/attendance/mark-register";
import type { Register } from "./service";

/** The register as plain data for the client component (dates as ISO strings). */
export function registerView(r: Register): RegisterView {
  return {
    section: { id: r.section.id, label: r.section.label, className: r.section.className },
    date: r.date,
    today: r.today,
    day: { kind: r.day.kind, title: r.day.title },
    marked: r.marked
      ? {
          counts: r.marked.counts,
          markedAt: r.marked.markedAt.toISOString(),
          markedBy: r.marked.markedBy,
          updatedAt: r.marked.updatedAt?.toISOString() ?? null,
          updatedBy: r.marked.updatedBy,
        }
      : null,
    window: r.window,
    students: r.students,
  };
}
