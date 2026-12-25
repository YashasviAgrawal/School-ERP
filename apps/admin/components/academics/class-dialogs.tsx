"use client";
import * as React from "react";
import { sectionLabel, type ClassView, type SectionView, type SubjectView } from "@erp/contracts";
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { Note } from "../bits";

/** Add a class (with its sections and subjects) or rename one. */
export function ClassDialog({
  open,
  onOpenChange,
  cls,
  subjects,
  sessionId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  cls?: ClassView;
  subjects: SubjectView[];
  /** The year a new class goes into (this year when left out). */
  sessionId?: string;
  onSaved: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <ClassForm cls={cls} subjects={subjects.filter((s) => s.active)} sessionId={sessionId} onSaved={onSaved} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ClassForm({
  cls,
  subjects,
  sessionId,
  onSaved,
  onClose,
}: {
  cls?: ClassView;
  subjects: SubjectView[];
  sessionId?: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [name, setName] = React.useState(cls?.name ?? "");
  const [sections, setSections] = React.useState("A");
  const [picked, setPicked] = React.useState<string[]>(() => subjects.filter((s) => s.kind === "scholastic").map((s) => s.id));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const sectionNames = sections
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Enter the class name.");
    if (!cls && !sectionNames.length) return setError("Add at least one section, e.g. A.");
    setBusy(true);
    try {
      if (cls) await api.patch(`/academics/classes/${cls.id}`, { name });
      else await api.post("/academics/classes", { sessionId, name, sections: sectionNames, subjectIds: picked });
      toast.success(cls ? "Class renamed" : `${name.trim()} added`);
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{cls ? `Rename ${cls.name}` : "Add a class"}</DialogTitle>
        <DialogDescription>
          {cls ? "The new name shows everywhere: lists, report cards and the app." : "It's added at the end of your classes; move it up from its menu."}
        </DialogDescription>
      </DialogHeader>
      <div className="mt-5 space-y-4">
        <Field label="Class name" required>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Class 6 or UKG" maxLength={40} autoFocus />
        </Field>
        {!cls && (
          <>
            <Field
              label="Sections"
              hint={sectionNames.length ? `Sections ${sectionNames.map((s) => (s.length <= 2 ? s.toUpperCase() : s)).join(", ")}` : "Separate with commas"}
            >
              <Input value={sections} onChange={(e) => setSections(e.target.value)} placeholder="A, B, C" />
            </Field>
            {subjects.length > 0 && (
              <fieldset>
                <legend className="mb-2 text-[13px] font-medium">Subjects taught</legend>
                <div className="grid max-h-56 grid-cols-2 gap-1 overflow-y-auto rounded-xl border p-2">
                  {subjects.map((s) => (
                    <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted/60">
                      <Checkbox checked={picked.includes(s.id)} onCheckedChange={(v) => setPicked(v ? [...picked, s.id] : picked.filter((x) => x !== s.id))} />
                      <span className="truncate">{s.name}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </>
        )}
        {error && <Note tone="danger">{error}</Note>}
      </div>
      <DialogFooter className="mt-6">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          {cls ? "Save" : "Add class"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Add a section to a class, or change its name, room and size. */
export function SectionDialog({
  open,
  onOpenChange,
  cls,
  section,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  cls?: ClassView;
  section?: SectionView;
  onSaved: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {cls && <SectionForm cls={cls} section={section} onSaved={onSaved} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function SectionForm({ cls, section, onSaved, onClose }: { cls: ClassView; section?: SectionView; onSaved: () => void; onClose: () => void }) {
  const next = String.fromCharCode(65 + cls.sections.length);
  const [name, setName] = React.useState(section?.name ?? (cls.sections.length < 26 ? next : ""));
  const [room, setRoom] = React.useState(section?.room ?? "");
  const [capacity, setCapacity] = React.useState(section?.capacity ? String(section.capacity) : "");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cap = capacity.trim() ? Number(capacity) : null;
    if (cap !== null && (!Number.isInteger(cap) || cap < 1 || cap > 500)) return setError("Enter the most students as a whole number, from 1 to 500.");
    if (section && cap !== null && cap < section.students)
      return setError(`${section.students} students are already in this section; the limit can't be lower.`);
    setBusy(true);
    const body = { name, room: room.trim() || null, capacity: cap };
    try {
      if (section) await api.patch(`/academics/sections/${section.id}`, body);
      else await api.post(`/academics/classes/${cls.id}/sections`, body);
      toast.success(section ? "Section saved" : `Section ${sectionLabel(cls.name, name.trim().toUpperCase())} added`);
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{section ? `Section ${sectionLabel(cls.name, section.name)}` : `Add a section to ${cls.name}`}</DialogTitle>
        <DialogDescription>A limit stops admissions and moves once the section is full.</DialogDescription>
      </DialogHeader>
      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <Field label="Section" required>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="A" maxLength={20} autoFocus />
        </Field>
        <Field label="Room">
          <Input value={room} onChange={(e) => setRoom(e.target.value)} placeholder="e.g. 12" maxLength={30} />
        </Field>
        <Field label="Most students">
          <Input value={capacity} onChange={(e) => setCapacity(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="No limit" />
        </Field>
      </div>
      {error && (
        <Note tone="danger" className="mt-4">
          {error}
        </Note>
      )}
      <DialogFooter className="mt-6">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          {section ? "Save" : "Add section"}
        </Button>
      </DialogFooter>
    </form>
  );
}
