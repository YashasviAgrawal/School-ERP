import type { TeachingSection } from "@/server/context/teacher";

/**
 * The sections and subjects a teacher may post for: their own subjects, plus a
 * "General note" in a section they are class teacher of.
 */
export function postableSections(teaching: TeachingSection[]) {
  return teaching
    .filter((t) => t.isClassTeacher || t.subjects.length)
    .map((t) => ({ sectionId: t.sectionId, label: t.label, isClassTeacher: t.isClassTeacher, subjects: t.subjects }));
}
