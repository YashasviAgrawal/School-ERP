"use client";
import * as React from "react";
import Link from "next/link";
import { BookOpenCheck, Check } from "lucide-react";
import { SUBJECT_KIND_LABEL, sectionLabel, type ClassView, type SubjectView, type TeacherOption } from "@erp/contracts";
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Input,
  Select,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { Note } from "../bits";
import { byRole } from "./by-role";

/**
 * One class's subjects (which ones, how many periods a week) and who teaches
 * each in every section. Teachers save as they're picked; the subject list
 * saves with its button.
 */
export function ClassSubjectsSheet({
  cls,
  onClose,
  subjects,
  teachers,
  canEdit,
  canAssign,
  onChanged,
}: {
  cls: ClassView | null;
  onClose: () => void;
  subjects: SubjectView[];
  teachers?: TeacherOption[];
  canEdit: boolean;
  canAssign: boolean;
  onChanged: () => void;
}) {
  return (
    <Sheet open={Boolean(cls)} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-[min(46rem,100vw)]">
        {cls && (
          <div className="flex h-full flex-col">
            <div className="border-b px-6 pb-4 pt-6">
              <SheetTitle>{cls.name}: subjects and teachers</SheetTitle>
              <SheetDescription className="mt-1">
                Subject teachers see their sections in the app, mark attendance there and enter marks for their subject.
              </SheetDescription>
            </div>
            <Tabs defaultValue={canAssign && cls.subjects.length ? "teachers" : "subjects"} className="flex min-h-0 flex-1 flex-col">
              <div className="px-6 pt-4">
                <TabsList>
                  {canAssign && <TabsTrigger value="teachers">Teachers</TabsTrigger>}
                  <TabsTrigger value="subjects">Subjects taught</TabsTrigger>
                </TabsList>
              </div>
              {canAssign && (
                <TabsContent value="teachers" className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
                  <TeacherGrid cls={cls} teachers={teachers} onChanged={onChanged} />
                </TabsContent>
              )}
              <TabsContent value="subjects" className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
                <SubjectPicker
                  key={cls.id + cls.subjects.map((s) => s.subjectId).join()}
                  cls={cls}
                  subjects={subjects}
                  canEdit={canEdit}
                  onChanged={onChanged}
                />
              </TabsContent>
            </Tabs>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function TeacherGrid({ cls, teachers, onChanged }: { cls: ClassView; teachers?: TeacherOption[]; onChanged: () => void }) {
  const [saving, setSaving] = React.useState<string | null>(null);

  if (!cls.subjects.length)
    return (
      <EmptyState compact icon={BookOpenCheck} title="No subjects yet" description="Pick the subjects this class is taught in the Subjects taught tab first." />
    );

  const set = async (sectionId: string, subjectId: string, membershipId: string | null) => {
    const key = `${sectionId}:${subjectId}`;
    setSaving(key);
    try {
      await api.put(`/academics/sections/${sectionId}/subjects/${subjectId}/teacher`, { membershipId });
      toast.success(membershipId ? "Teacher saved" : "Teacher taken off");
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="w-full text-sm">
        <thead className="bg-muted/40">
          <tr className="border-b">
            <th className="sticky left-0 bg-muted/40 px-4 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Subject</th>
            {cls.sections.map((s) => (
              <th key={s.id} className="min-w-44 px-3 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {sectionLabel(cls.name, s.name)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cls.subjects.map((sub) => (
            <tr key={sub.subjectId} className="border-b last:border-0">
              <td className="sticky left-0 bg-popover px-4 py-2.5">
                <div className="font-medium">{sub.name}</div>
                {sub.kind === "co_scholastic" && <div className="text-xs text-muted-foreground">{SUBJECT_KIND_LABEL.co_scholastic}</div>}
              </td>
              {cls.sections.map((sec) => {
                const current = sec.subjectTeachers[sub.subjectId];
                const key = `${sec.id}:${sub.subjectId}`;
                return (
                  <td key={sec.id} className="px-3 py-2">
                    {teachers ? (
                      <Select
                        value={current?.membershipId ?? ""}
                        disabled={saving === key}
                        onChange={(e) => void set(sec.id, sub.subjectId, e.target.value || null)}
                        aria-label={`${sub.name} teacher in ${sectionLabel(cls.name, sec.name)}`}
                        className={cn("h-9", !current && "text-muted-foreground")}
                      >
                        <option value="">Not assigned</option>
                        {byRole(teachers).map((g) => (
                          <optgroup key={g.role} label={g.role}>
                            {g.list.map((t) => (
                              <option key={t.membershipId} value={t.membershipId}>
                                {t.name}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </Select>
                    ) : (
                      <span className="text-muted-foreground">{current?.name ?? "Not assigned"}</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SubjectPicker({ cls, subjects, canEdit, onChanged }: { cls: ClassView; subjects: SubjectView[]; canEdit: boolean; onChanged: () => void }) {
  const initial = React.useMemo(
    () => new Map(cls.subjects.map((s) => [s.subjectId, s.periodsPerWeek === null ? "" : String(s.periodsPerWeek)])),
    [cls.subjects],
  );
  const [picked, setPicked] = React.useState(initial);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // subjects switched off stay listed while a class still has them
  const shown = subjects.filter((s) => s.active || initial.has(s.id));
  const changed = picked.size !== initial.size || [...picked].some(([id, p]) => initial.get(id) !== p);

  const save = async () => {
    setError(null);
    setBusy(true);
    try {
      const list = shown.filter((s) => picked.has(s.id)).map((s) => ({ subjectId: s.id, periodsPerWeek: picked.get(s.id) ? Number(picked.get(s.id)) : null }));
      await api.put(`/academics/classes/${cls.id}/subjects`, { subjects: list });
      toast.success(`${cls.name}'s subjects saved`);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!shown.length)
    return (
      <EmptyState
        compact
        icon={BookOpenCheck}
        title="No subjects in the school yet"
        description="Add the school's subjects first; then pick which this class is taught."
        action={
          canEdit ? (
            <Button asChild variant="outline">
              <Link href="/subjects">Go to subjects</Link>
            </Button>
          ) : undefined
        }
      />
    );

  return (
    <div className="space-y-4">
      <ul className="divide-y rounded-xl border">
        {shown.map((s) => {
          const on = picked.has(s.id);
          return (
            <li key={s.id} className={cn("flex items-center gap-3 px-4 py-2.5", !on && "text-muted-foreground")}>
              <Checkbox
                id={`subj-${s.id}`}
                checked={on}
                disabled={!canEdit}
                onCheckedChange={(v) => {
                  const next = new Map(picked);
                  if (v) next.set(s.id, "");
                  else next.delete(s.id);
                  setPicked(next);
                }}
              />
              <label htmlFor={`subj-${s.id}`} className="min-w-0 flex-1 cursor-pointer">
                <span className={cn("font-medium", on && "text-foreground")}>{s.name}</span>
                {s.code && <span className="ml-2 text-xs text-muted-foreground">{s.code}</span>}
                {!s.active && (
                  <Badge tone="warning" className="ml-2">
                    Switched off
                  </Badge>
                )}
              </label>
              {on && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Input
                    value={picked.get(s.id) ?? ""}
                    disabled={!canEdit}
                    onChange={(e) => setPicked(new Map(picked).set(s.id, e.target.value.replace(/\D/g, "").slice(0, 2)))}
                    inputMode="numeric"
                    className="h-8 w-14 text-center"
                    aria-label={`Periods a week of ${s.name}`}
                    placeholder="–"
                  />
                  periods a week
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {error && <Note tone="danger">{error}</Note>}
      {canEdit && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">A subject with marks or a teacher can only be taken off once those are cleared.</p>
          <Button onClick={() => void save()} loading={busy} disabled={!changed}>
            <Check /> Save subjects
          </Button>
        </div>
      )}
    </div>
  );
}
