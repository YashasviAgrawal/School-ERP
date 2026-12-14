"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Search, UserMinus, UserPlus } from "lucide-react";
import { Avatar, Popover, PopoverContent, PopoverTrigger } from "@/components/ui/misc";
import { setTeacherAction } from "@/server/core/academics/actions";
import { cn } from "@/lib/utils";

export type StaffOption = { staffId: string; name: string; designation: string; photoUrl: string | null; classTeacherOf: string[]; subjects: { label: string }[] };

/**
 * Pick the class teacher (subjectId null) or a subject teacher for a section.
 * Each teacher shows their current load so the office can spread work fairly.
 */
export function TeacherPicker({
  staff,
  sectionId,
  subjectId,
  value,
  what,
  children,
  disabled,
  align = "start",
}: {
  staff: StaffOption[];
  sectionId: string;
  subjectId: string | null;
  value: string | null;
  what: string;
  children: React.ReactNode;
  disabled?: boolean;
  align?: "start" | "center" | "end";
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [pending, start] = React.useTransition();
  const list = staff.filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase()) || s.designation.toLowerCase().includes(q.toLowerCase()));

  const pick = (staffId: string | null) =>
    start(async () => {
      const res = await setTeacherAction({ sectionId, subjectId, staffId });
      if (!res.ok) {
        toast.error(res.error.message);
        return;
      }
      setOpen(false);
      setQ("");
      const who = staff.find((s) => s.staffId === staffId);
      toast.success(who ? `${who.name} · ${what}` : `${what}: teacher removed`);
      router.refresh();
    });

  if (disabled) return <>{children}</>;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} className="w-80 p-0">
        <div className="border-b p-3">
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">{what}</p>
          <label className="flex h-9 items-center gap-2 rounded-lg border bg-background px-2.5 text-sm focus-within:border-primary/50">
            <Search className="size-4 text-muted-foreground" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search staff" className="w-full bg-transparent outline-none placeholder:text-muted-foreground" />
          </label>
        </div>
        <ul className={cn("max-h-72 overflow-y-auto p-1.5", pending && "pointer-events-none opacity-60")}>
          {list.map((s) => {
            const on = s.staffId === value;
            const load = [s.classTeacherOf.length ? `Class teacher ${s.classTeacherOf.join(", ")}` : null, s.subjects.length ? `${s.subjects.length} subject class${s.subjects.length === 1 ? "" : "es"}` : null].filter(Boolean).join(" · ");
            return (
              <li key={s.staffId}>
                <button onClick={() => pick(s.staffId)} className={cn("flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition hover:bg-muted", on && "bg-primary/8")}>
                  <Avatar name={s.name} src={s.photoUrl} size={30} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{s.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{load || s.designation}</span>
                  </span>
                  {on && <Check className="size-4 text-primary" />}
                </button>
              </li>
            );
          })}
          {!list.length && <li className="px-3 py-6 text-center text-sm text-muted-foreground">No staff match “{q}”.</li>}
        </ul>
        {value && (
          <div className="border-t p-1.5">
            <button onClick={() => pick(null)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-danger transition hover:bg-danger-soft">
              <UserMinus className="size-4" /> Remove {staff.find((s) => s.staffId === value)?.name ?? "teacher"}
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** The clickable cell used on the assignment board. */
export function AssignmentCell({
  staff,
  sectionId,
  subjectId,
  teacher,
  what,
  editable,
}: {
  staff: StaffOption[];
  sectionId: string;
  subjectId: string | null;
  teacher: { staffId: string; name: string; draft: boolean } | null;
  what: string;
  editable: boolean;
}) {
  const short = teacher ? teacher.name.replace(/^(Dr\.|Mr\.|Mrs\.|Ms\.)\s+/, "") : "";
  return (
    <TeacherPicker staff={staff} sectionId={sectionId} subjectId={subjectId} value={teacher?.staffId ?? null} what={what} disabled={!editable} align="center">
      {teacher ? (
        <button
          title={teacher.draft ? `${teacher.name} (draft — confirm or change)` : teacher.name}
          className={cn(
            "flex h-9 w-full min-w-[8.5rem] items-center gap-1.5 rounded-lg border px-1.5 text-left text-xs transition",
            teacher.draft ? "border-dashed border-info/60 bg-info-soft/40" : "border-transparent bg-muted/50",
            editable && "hover:border-primary/40 hover:bg-primary/5",
          )}
        >
          <Avatar name={teacher.name} size={22} />
          <span className="min-w-0 flex-1 truncate font-medium">{short}</span>
          {teacher.draft && <span className="text-[10px] font-semibold uppercase text-info">draft</span>}
        </button>
      ) : (
        <button
          disabled={!editable}
          className="flex h-9 w-full min-w-[8.5rem] items-center justify-center gap-1 rounded-lg border border-dashed border-warning/60 text-xs font-medium text-[color-mix(in_oklch,var(--warning)_75%,black)] transition enabled:hover:bg-warning-soft"
        >
          <UserPlus className="size-3.5" /> {editable ? "Assign" : "—"}
        </button>
      )}
    </TeacherPicker>
  );
}
