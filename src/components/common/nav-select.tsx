"use client";

import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/input";

/** A dropdown that navigates: each option carries the URL to open. */
export function NavSelect({ value, groups, label, className }: { value: string; groups: { label: string; options: { value: string; label: string; href: string }[] }[]; label: string; className?: string }) {
  const router = useRouter();
  const hrefOf = new Map(groups.flatMap((g) => g.options.map((o) => [o.value, o.href] as const)));
  return (
    <Select value={value} aria-label={label} className={className} onChange={(e) => router.push(hrefOf.get(e.target.value) ?? "")}>
      {groups.map((g) =>
        g.label ? (
          <optgroup key={g.label} label={g.label}>
            {g.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </optgroup>
        ) : (
          g.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))
        ),
      )}
    </Select>
  );
}
