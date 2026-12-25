"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowLeft, BookOpenCheck, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { SUBJECT_KIND_LABEL, type Structure, type SubjectKind, type SubjectView } from "@erp/contracts";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Switch,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";

export function SubjectsPage() {
  return (
    <RequirePermission permission="academics.manage">
      <Subjects />
    </RequirePermission>
  );
}

function Subjects() {
  const structure = useApi<Structure>("/academics/structure");
  const [editing, setEditing] = React.useState<SubjectView | "new" | null>(null);
  const [deleting, setDeleting] = React.useState<SubjectView | null>(null);
  const subjects = structure.data?.subjects ?? [];

  const setActive = async (s: SubjectView, active: boolean) => {
    structure.setData((d) => d && { ...d, subjects: d.subjects.map((x) => (x.id === s.id ? { ...x, active } : x)) });
    try {
      await api.patch(`/academics/subjects/${s.id}`, { active });
      toast.success(active ? `${s.name} switched on` : `${s.name} switched off: it stays where it's taught, but can't be added to more classes`);
    } catch (e) {
      toast.error(errorMessage(e));
      structure.reload();
    }
  };

  return (
    <div>
      <Link href="/classes" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Classes and class teachers
      </Link>
      <PageHeader
        eyebrow="Teachers"
        title="Subjects and who teaches them"
        description="The school's subjects. Each class picks the ones it's taught, and who teaches them, from Classes and class teachers."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> Add a subject
          </Button>
        }
      />
      <Card className="overflow-hidden">
        {structure.error ? (
          <ErrorState error={structure.error} onRetry={structure.reload} />
        ) : !structure.data ? (
          <ListSkeleton className="p-4" />
        ) : subjects.length === 0 ? (
          <EmptyState
            icon={BookOpenCheck}
            title="No subjects yet"
            description="Add the subjects your school teaches: English, Mathematics, and activities graded without marks such as Art."
            action={
              <Button onClick={() => setEditing("new")}>
                <Plus /> Add a subject
              </Button>
            }
          />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Subject</TH>
                <TH>Kind</TH>
                <TH className="hidden sm:table-cell">Taught in</TH>
                <TH>In use</TH>
                <TH className="w-12">
                  <span className="sr-only">Actions</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {subjects.map((s) => (
                <TR key={s.id} className={cn(!s.active && "opacity-70")}>
                  <TD>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{s.name}</span>
                      {s.code && <Badge tone="outline">{s.code}</Badge>}
                    </div>
                  </TD>
                  <TD>
                    <Badge tone={s.kind === "scholastic" ? "primary" : "info"}>{SUBJECT_KIND_LABEL[s.kind]}</Badge>
                  </TD>
                  <TD className="hidden text-muted-foreground sm:table-cell">{s.classes ? pluralize(s.classes, "class", "classes") : "No class yet"}</TD>
                  <TD>
                    <Switch checked={s.active} onCheckedChange={(v) => void setActive(s, v)} aria-label={`${s.name} in use`} />
                  </TD>
                  <TD>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`More for ${s.name}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem onSelect={() => setEditing(s)}>
                          <Pencil /> Edit
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem tone="danger" onSelect={() => setDeleting(s)}>
                          <Trash2 /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <Dialog open={editing !== null} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          {editing !== null && <SubjectForm subject={editing === "new" ? undefined : editing} onSaved={structure.reload} onClose={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete ${deleting?.name ?? "subject"}?`}
        description={
          deleting?.classes
            ? `It's taught in ${pluralize(deleting.classes, "class", "classes")}. Take it off those classes first, or switch it off instead to keep its history.`
            : "It isn't taught in any class, so nothing else changes."
        }
        confirmLabel="Delete subject"
        onConfirm={async () => {
          if (!deleting) return;
          await api.delete(`/academics/subjects/${deleting.id}`);
          toast.success(`${deleting.name} deleted`);
          structure.reload();
        }}
      />
    </div>
  );
}

const KINDS: { v: SubjectKind; hint: string }[] = [
  { v: "scholastic", hint: "Exams with marks: English, Mathematics, Science." },
  { v: "co_scholastic", hint: "A grade on the report card, no marks: Art, Music, Sports." },
];

function SubjectForm({ subject, onSaved, onClose }: { subject?: SubjectView; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = React.useState(subject?.name ?? "");
  const [code, setCode] = React.useState(subject?.code ?? "");
  const [kind, setKind] = React.useState<SubjectKind>(subject?.kind ?? "scholastic");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Enter the subject name.");
    setBusy(true);
    try {
      const body = { name, code: code.trim() || null, kind };
      if (subject) await api.patch(`/academics/subjects/${subject.id}`, body);
      else await api.post("/academics/subjects", body);
      toast.success(subject ? "Subject saved" : `${name.trim()} added`);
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
        <DialogTitle>{subject ? `Edit ${subject.name}` : "Add a subject"}</DialogTitle>
        <DialogDescription>The name shows on timetables, marks entry and report cards.</DialogDescription>
      </DialogHeader>
      <div className="mt-5 space-y-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
          <Field label="Subject name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mathematics" maxLength={60} autoFocus />
          </Field>
          <Field label="Short code">
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="MATH" maxLength={12} />
          </Field>
        </div>
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium">Kind</legend>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
            {KINDS.map((k) => (
              <button
                key={k.v}
                type="button"
                role="radio"
                aria-checked={kind === k.v}
                onClick={() => setKind(k.v)}
                className={cn(
                  "rounded-xl border p-3 text-left transition",
                  kind === k.v ? "border-primary-ink bg-primary/5 ring-4 ring-primary-ink/10" : "hover:border-foreground/20",
                )}
              >
                <div className="text-sm font-medium">{SUBJECT_KIND_LABEL[k.v]}</div>
                <div className="mt-0.5 text-xs text-muted-foreground">{k.hint}</div>
              </button>
            ))}
          </div>
        </fieldset>
        {error && <Note tone="danger">{error}</Note>}
      </div>
      <DialogFooter className="mt-6">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          {subject ? "Save" : "Add subject"}
        </Button>
      </DialogFooter>
    </form>
  );
}
