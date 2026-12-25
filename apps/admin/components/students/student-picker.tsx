"use client";
import * as React from "react";
import { Search, X } from "lucide-react";
import type { StudentListItem, StudentPage } from "@erp/contracts";
import { Avatar, Button, Input, cn } from "@erp/ui";
import { useApi } from "@/lib/use-api";
import { StudentStatusBadge } from "./shared";

export type PickedStudent = Pick<StudentListItem, "id" | "name" | "admissionNo" | "classLabel" | "status" | "photoUrl">;

/** Find a student by name or admission number, then show who was picked with a way to change it. */
export function StudentPicker({
  value,
  onChange,
  status = "active",
  autoFocus,
}: {
  value: PickedStudent | null;
  onChange: (s: PickedStudent | null) => void;
  status?: "active" | "all";
  autoFocus?: boolean;
}) {
  const [typed, setTyped] = React.useState("");
  const [q, setQ] = React.useState("");
  const [active, setActive] = React.useState(0);

  React.useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 200);
    return () => clearTimeout(t);
  }, [typed]);

  const results = useApi<StudentPage>(!value && q.length >= 2 ? "/students" : null, { q, status, limit: 8 });
  const items = results.data?.items ?? [];

  if (value)
    return (
      <div className="flex items-center gap-3 rounded-xl border bg-muted/30 p-3">
        <Avatar name={value.name} src={value.photoUrl} size={40} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{value.name}</div>
          <div className="truncate text-xs text-muted-foreground">{[value.classLabel, value.admissionNo].filter(Boolean).join(" · ")}</div>
        </div>
        {value.status !== "active" && <StudentStatusBadge status={value.status} />}
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
          <X /> Change
        </Button>
      </div>
    );

  const pick = (s: StudentListItem) => {
    onChange(s);
    setTyped("");
    setQ("");
  };

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setActive((i) => Math.min(items.length - 1, i + 1));
          else if (e.key === "ArrowUp") setActive((i) => Math.max(0, i - 1));
          else if (e.key === "Enter" && items[active]) {
            e.preventDefault();
            pick(items[active]);
          } else return;
          e.preventDefault();
        }}
        placeholder="Type a name or admission number"
        className="pl-9"
        aria-label="Find the student"
        role="combobox"
        aria-expanded={q.length >= 2}
        autoFocus={autoFocus}
      />
      {q.length >= 2 && (
        <div className="absolute inset-x-0 top-full z-10 mt-1.5 overflow-hidden rounded-xl border bg-popover shadow-lifted" role="listbox">
          {results.loading && !results.data ? (
            <div className="px-4 py-3 text-sm text-muted-foreground">Looking…</div>
          ) : items.length === 0 ? (
            <div className="px-4 py-3 text-sm text-muted-foreground">No student matches &ldquo;{q}&rdquo;.</div>
          ) : (
            items.map((s, i) => (
              <button
                key={s.id}
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(s)}
                className={cn("flex w-full items-center gap-3 px-3 py-2 text-left text-sm", i === active && "bg-muted")}
              >
                <Avatar name={s.name} src={s.photoUrl} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{s.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[s.classLabel, s.admissionNo].filter(Boolean).join(" · ")}</span>
                </span>
                {s.status !== "active" && <StudentStatusBadge status={s.status} />}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
