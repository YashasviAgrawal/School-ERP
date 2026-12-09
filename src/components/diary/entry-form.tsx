"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, CircleAlert, FileText, Paperclip, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { DIARY_STYLE } from "@/components/diary/entry-card";
import { deleteDiaryAction, postDiaryAction, updateDiaryAction } from "@/server/modules/diary/actions";
import { addDays, fmtDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Section = { sectionId: string; label: string; isClassTeacher: boolean; subjects: { id: string; name: string; color: string }[] };
type Existing = {
  id: string;
  sectionId: string;
  subjectId: string | null;
  date: string;
  type: "homework" | "classwork" | "note";
  body: string;
  dueDate: string | null;
  files: { id: string; name: string; url: string; isImage: boolean }[];
};
type Picked = { key: string; file: File; preview: string | null };

const MAX_FILES = 5;

/** Phone photos are 3–6 MB; shrink them to a readable 1600px JPEG before upload. */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif" || file.size < 600_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

export function DiaryForm({ sections, today, existing, preset }: { sections: Section[]; today: string; existing?: Existing; preset?: { sectionId?: string; subjectId?: string } }) {
  const router = useRouter();
  const first = sections.find((s) => s.sectionId === (existing?.sectionId ?? preset?.sectionId)) ?? sections[0];
  const [sectionId, setSectionId] = React.useState(first?.sectionId ?? "");
  const section = sections.find((s) => s.sectionId === sectionId);
  const initialSubject = existing ? existing.subjectId : (section?.subjects.find((s) => s.id === preset?.subjectId)?.id ?? section?.subjects[0]?.id ?? null);
  const [subjectId, setSubjectId] = React.useState<string | null>(initialSubject);
  const [type, setType] = React.useState<Existing["type"]>(existing?.type ?? (initialSubject ? "homework" : "note"));
  const [date, setDate] = React.useState(existing?.date ?? today);
  const [body, setBody] = React.useState(existing?.body ?? "");
  const [due, setDue] = React.useState<string>(existing?.dueDate ?? addDays(today, 1));
  const [keep, setKeep] = React.useState(existing?.files ?? []);
  const [picked, setPicked] = React.useState<Picked[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const photoRef = React.useRef<HTMLInputElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  // free the photo previews when the form goes away
  const previews = React.useRef<string[]>([]);
  React.useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const pickSection = (id: string) => {
    setSectionId(id);
    const s = sections.find((x) => x.sectionId === id);
    const keepSubject = s?.subjects.find((x) => x.id === subjectId);
    if (!keepSubject) {
      const next = s?.subjects[0]?.id ?? null;
      setSubjectId(next);
      if (!next) setType("note");
    }
  };

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    const room = MAX_FILES - keep.length - picked.length;
    if (room <= 0) return toast.error(`You can attach up to ${MAX_FILES} files.`);
    const files = await Promise.all([...list].slice(0, room).map(shrink));
    const big = files.find((f) => f.size > 10 * 1024 * 1024);
    if (big) return toast.error(`“${big.name}” is larger than 10 MB.`);
    const added = files.map((file) => ({ key: `${file.name}-${file.size}-${Math.random()}`, file, preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : null }));
    previews.current.push(...added.flatMap((a) => (a.preview ? [a.preview] : [])));
    setPicked((p) => [...p, ...added]);
  };

  const submit = () =>
    start(async () => {
      setError(null);
      const form = new FormData();
      form.set("payload", JSON.stringify({ sectionId, subjectId, date, type, body, dueDate: type === "homework" ? due || null : null, keepFileIds: keep.map((k) => k.id) }));
      for (const p of picked) form.append("files", p.file);
      const res = existing ? await updateDiaryAction(existing.id, form) : await postDiaryAction(form);
      if (!res.ok) return setError(res.error.message);
      toast.success(existing ? "Diary entry updated" : `${DIARY_STYLE[type].label} posted to ${section?.label}`, {
        description: existing ? undefined : "Parents get it in today's diary digest.",
      });
      router.push("/teacher/diary");
      router.refresh();
    });

  if (!sections.length) return null;
  const subjects = section?.subjects ?? [];
  const dateChips = [
    { v: today, label: "Today" },
    { v: addDays(today, -1), label: "Yesterday" },
    { v: addDays(today, 1), label: "Tomorrow" },
  ];
  const dueChips = [
    { v: addDays(date, 1), label: "Next day" },
    { v: addDays(date, 2), label: "In 2 days" },
    { v: addDays(date, 7), label: "In a week" },
  ];
  const chip = (on: boolean) => cn("rounded-full border px-3 py-1.5 text-sm font-medium transition active:scale-95", on ? "border-primary bg-primary text-primary-foreground" : "bg-card");

  return (
    <div className="space-y-5 pb-28">
      <Field label="Class">
        <Select value={sectionId} onChange={(e) => pickSection(e.target.value)} disabled={!!existing}>
          {sections.map((s) => (
            <option key={s.sectionId} value={s.sectionId}>
              Class {s.label}
            </option>
          ))}
        </Select>
      </Field>

      <div>
        <p className="mb-2 text-sm font-medium">Subject</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Subject">
          {subjects.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={subjectId === s.id}
              onClick={() => {
                setSubjectId(s.id);
                if (type === "note" && !existing) setType("homework");
              }}
              className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition active:scale-95", subjectId === s.id ? "border-transparent text-white shadow-soft" : "bg-card")}
              style={subjectId === s.id ? { background: s.color } : undefined}
            >
              {subjectId !== s.id && <span className="size-2 rounded-full" style={{ background: s.color }} />}
              {s.name}
            </button>
          ))}
          {section?.isClassTeacher && (
            <button
              type="button"
              role="radio"
              aria-checked={subjectId === null}
              onClick={() => {
                setSubjectId(null);
                setType("note");
              }}
              className={chip(subjectId === null)}
            >
              General note
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-muted p-1" role="radiogroup" aria-label="Type">
        {(["homework", "classwork", "note"] as const).map((t) => {
          const st = DIARY_STYLE[t];
          return (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={type === t}
              onClick={() => setType(t)}
              className={cn("flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium transition", type === t ? "bg-card shadow-soft" : "text-muted-foreground")}
            >
              <st.icon className="size-4" /> {st.label}
            </button>
          );
        })}
      </div>

      <Field label={type === "homework" ? "What should they do?" : type === "classwork" ? "What was covered?" : "Message"}>
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={5}
          maxLength={2000}
          placeholder={type === "homework" ? "e.g. Exercise 6.2, questions 1 to 8. Show all steps." : type === "classwork" ? "e.g. Introduction to integers on the number line." : "e.g. Please send a packed lunch tomorrow."}
        />
      </Field>

      <div>
        <p className="mb-2 text-sm font-medium">Date</p>
        <div className="flex flex-wrap items-center gap-2">
          {dateChips.map((c) => (
            <button key={c.v} type="button" onClick={() => setDate(c.v)} className={chip(date === c.v)}>
              {c.label}
            </button>
          ))}
          <Input type="date" value={date} min={addDays(today, -7)} max={addDays(today, 14)} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-9 w-40" aria-label="Pick a date" />
        </div>
      </div>

      {type === "homework" && (
        <div>
          <p className="mb-2 text-sm font-medium">Due</p>
          <div className="flex flex-wrap items-center gap-2">
            {dueChips.map((c) => (
              <button key={c.label} type="button" onClick={() => setDue(c.v)} className={chip(due === c.v)}>
                {c.label}
              </button>
            ))}
            <Input type="date" value={due} min={date} onChange={(e) => setDue(e.target.value)} className="h-9 w-40" aria-label="Due date" />
          </div>
          {due && <p className="mt-1.5 text-xs text-muted-foreground">Due {fmtDate(due, "weekday")}</p>}
        </div>
      )}

      <div>
        <p className="mb-2 text-sm font-medium">Photos or PDF</p>
        <div className="flex flex-wrap gap-2">
          {keep.map((f) => (
            <Thumb key={f.id} name={f.name} src={f.isImage ? f.url : null} onRemove={() => setKeep((k) => k.filter((x) => x.id !== f.id))} />
          ))}
          {picked.map((p) => (
            <Thumb key={p.key} name={p.file.name} src={p.preview} onRemove={() => setPicked((x) => x.filter((y) => y.key !== p.key))} />
          ))}
          {keep.length + picked.length < MAX_FILES && (
            <>
              <button type="button" onClick={() => photoRef.current?.click()} className="flex size-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed text-xs font-medium text-muted-foreground transition active:scale-95">
                <Camera className="size-5" /> Photo
              </button>
              <button type="button" onClick={() => fileRef.current?.click()} className="flex size-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed text-xs font-medium text-muted-foreground transition active:scale-95">
                <Paperclip className="size-5" /> File
              </button>
            </>
          )}
        </div>
        <input ref={photoRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => (void addFiles(e.target.files), (e.target.value = ""))} />
        <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => (void addFiles(e.target.files), (e.target.value = ""))} />
        <p className="mt-1.5 text-xs text-muted-foreground">A photo of the board or worksheet helps parents. Up to {MAX_FILES} files.</p>
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-sm text-danger">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> {error}
        </p>
      )}

      {existing && (
        <Button variant="ghost" className="w-full text-danger" onClick={() => setConfirmDelete(true)}>
          <Trash2 /> Delete this entry
        </Button>
      )}

      <div className="fixed inset-x-0 z-30 border-t bg-background/95 px-4 py-3 backdrop-blur" style={{ bottom: "calc(env(safe-area-inset-bottom) + 64px)" }}>
        <div className="mx-auto max-w-lg">
          <Button className="h-12 w-full text-base" onClick={submit} loading={pending} disabled={body.trim().length < 2 || !sectionId}>
            {existing ? "Save changes" : `Post ${DIARY_STYLE[type].label.toLowerCase()}`}
          </Button>
        </div>
      </div>

      {existing && (
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          tone="danger"
          title="Delete this diary entry?"
          description="Parents will no longer see it. If the digest has already gone out, they may have read it."
          confirmLabel="Delete"
          onConfirm={async () => {
            const res = await deleteDiaryAction(existing.id);
            if (res.ok) {
              toast.success("Entry deleted");
              router.push("/teacher/diary");
              router.refresh();
            }
            return res;
          }}
        />
      )}
    </div>
  );
}

function Thumb({ name, src, onRemove }: { name: string; src: string | null; onRemove: () => void }) {
  return (
    <div className="relative size-20 overflow-hidden rounded-xl border bg-muted">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- local previews and signed links
        <img src={src} alt={name} className="size-full object-cover" />
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-1 px-1 text-center">
          <FileText className="size-5 text-danger" />
          <span className="line-clamp-2 text-[10px] leading-tight text-muted-foreground">{name}</span>
        </div>
      )}
      <button type="button" onClick={onRemove} aria-label={`Remove ${name}`} className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white">
        <X className="size-3.5" />
      </button>
    </div>
  );
}
