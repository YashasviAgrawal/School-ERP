"use client";
import * as React from "react";
import { STUDENT_STATUS_LABEL, sectionLabel, type StudentStatus, type Structure } from "@erp/contracts";
import { Badge, Select } from "@erp/ui";

export type SectionOption = { id: string; label: string; classId: string; className: string; students: number; capacity: number | null };

/** Every section of the year, in the school's class order, with "6 A" labels. */
export function sectionOptions(s: Structure | undefined): SectionOption[] {
  return (
    s?.classes.flatMap((c) =>
      c.sections.map((x) => ({ id: x.id, label: sectionLabel(c.name, x.name), classId: c.id, className: c.name, students: x.students, capacity: x.capacity })),
    ) ?? []
  );
}

export function StudentStatusBadge({ status }: { status: StudentStatus }) {
  const tone = status === "active" ? "success" : status === "tc_issued" ? "warning" : "neutral";
  return (
    <Badge tone={tone} dot>
      {STUDENT_STATUS_LABEL[status]}
    </Badge>
  );
}

/** A section picker grouped by class, with how full each section is. */
export function SectionSelect({
  sections,
  value,
  onChange,
  placeholder = "Pick a section",
  showRoom = true,
  exclude,
  ...rest
}: {
  sections: SectionOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  showRoom?: boolean;
  exclude?: string;
} & Omit<React.ComponentProps<"select">, "value" | "onChange">) {
  const byClass = new Map<string, SectionOption[]>();
  for (const s of sections) byClass.set(s.className, [...(byClass.get(s.className) ?? []), s]);
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
      <option value="">{placeholder}</option>
      {[...byClass].map(([cls, list]) => (
        <optgroup key={cls} label={cls}>
          {list.map((s) => {
            const full = s.capacity !== null && s.students >= s.capacity;
            return (
              <option key={s.id} value={s.id} disabled={s.id === exclude}>
                {s.label}
                {showRoom ? ` · ${s.students}${s.capacity ? ` of ${s.capacity}` : ""} students${full ? " (full)" : ""}` : ""}
              </option>
            );
          })}
        </optgroup>
      ))}
    </Select>
  );
}
