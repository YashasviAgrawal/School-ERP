"use client";
import * as React from "react";
import { BellRing, BookMarked, Clock, Eye, FileText, Image as ImageIcon, Loader2, NotebookPen, Paperclip, Plus, Trash2, X } from "lucide-react";
import {
  DIARY_DIGEST_TIMES,
  DIARY_KIND_LABEL,
  type DiaryKind,
  type DiarySettings,
  type HomeworkList,
  type HomeworkView,
  type MyLessonDay,
  type Structure,
} from "@erp/contracts";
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
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Switch,
  Textarea,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { fileSize, uploadFile } from "@/lib/files";
import { indiaDay } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { ExcelButton } from "../excel-button";
import { addDays, relativeDay } from "../attendance/shared";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { type SectionOption, SectionSelect, sectionOptions } from "../students/shared";
import { SubjectDot } from "../syllabus/shared";
import { dueLabel } from "./shared";
import { HomeworkTabs } from "./tabs";

export function HomeworkPage() {
  return (
    <RequirePermission permission={["homework.monitor", "homework.post"]}>
      <Diary />
    </RequirePermission>
  );
}

const RANGES = [
  { v: "14", label: "The last two weeks" },
  { v: "30", label: "The last month" },
  { v: "90", label: "The last three months" },
];

/** "18:00" → "6 pm", "16:30" → "4:30 pm" */
export function clockLabel(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

const KIND_TONE: Record<DiaryKind, "info" | "primary" | "warning"> = { homework: "info", classwork: "primary", note: "warning" };

function Diary() {
  const session = useSession();
  const today = indiaDay(new Date());
  const [range, setRange] = React.useState("14");
  const [section, setSection] = React.useState("");
  const [posting, setPosting] = React.useState(false);
  const { data, error, loading, reload } = useApi<HomeworkList>("/homework", { from: addDays(today, -Number(range)) });
  const settings = useApi<DiarySettings>("/homework/settings");
  const canPost = session.can("homework.post");

  const { sections, shown, days } = React.useMemo(() => {
    const items = data?.items ?? [];
    const all = new Map<string, string>();
    for (const h of items) all.set(h.section.id, h.section.label);
    const shown = items.filter((h) => !section || h.section.id === section);
    const byDay = new Map<string, HomeworkView[]>();
    for (const h of shown) byDay.set(h.setOn, [...(byDay.get(h.setOn) ?? []), h]);
    return {
      sections: [...all.entries()].sort((a, b) => a[1].localeCompare(b[1], "en", { numeric: true })),
      shown,
      days: [...byDay.entries()],
    };
  }, [data, section]);
  const dueSoon = shown.filter((h) => h.dueOn && h.dueOn >= today && h.dueOn <= addDays(today, 1)).length;

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Homework & daily log"
        description="The diary: homework, classwork and notes for each section, from teachers in the app or from here. Families see a post in the app at once."
        actions={
          <>
            <ExcelButton
              path="/homework/export"
              query={{ from: addDays(today, -Number(range)), sectionId: section || undefined }}
              fileName="Diary.xlsx"
              disabled={shown.length === 0}
            />
            {canPost ? (
              <Button onClick={() => setPosting(true)}>
                <Plus /> Post to the diary
              </Button>
            ) : null}
          </>
        }
      />
      <HomeworkTabs />

      {settings.data && <SettingsStrip settings={settings.data} onChanged={(s) => settings.setData(s)} />}

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-56">
          <Select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Posted in">
            {RANGES.map((r) => (
              <option key={r.v} value={r.v}>
                {r.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-full sm:w-44">
          <Select value={section} onChange={(e) => setSection(e.target.value)} aria-label="Section">
            <option value="">All sections</option>
            {sections.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        {data && (
          <p className="text-sm text-muted-foreground">
            {pluralize(shown.length, "post")}
            {dueSoon ? `, ${dueSoon} due today or tomorrow` : ""}
          </p>
        )}
      </div>

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton rows={6} />
      ) : shown.length === 0 ? (
        <Card>
          <EmptyState
            icon={NotebookPen}
            title="Nothing in the diary yet"
            description="Posts show here as teachers add them in the app, or as you post them here."
            action={
              canPost ? (
                <Button variant="outline" onClick={() => setPosting(true)}>
                  <Plus /> Post to the diary
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")}>
          {days.map(([day, list]) => (
            <section key={day} aria-label={relativeDay(day, today)}>
              <h2 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Posted {relativeDay(day, today).replace(/^(Today|Yesterday)$/, (m) => m.toLowerCase())} · {list.length}
              </h2>
              <Card className="divide-y overflow-hidden">
                {list.map((h) => (
                  <Item key={h.id} h={h} today={today} digestAt={settings.data?.digestAt ?? null} onRemoved={reload} />
                ))}
              </Card>
            </section>
          ))}
        </div>
      )}

      {posting && (
        <PostDialog
          onClose={() => setPosting(false)}
          onPosted={() => {
            setPosting(false);
            reload();
          }}
          digestAt={settings.data?.digestAt ?? null}
        />
      )}
    </div>
  );
}

/* ----------------------------------------------------------- the settings */

function SettingsStrip({ settings, onChanged }: { settings: DiarySettings; onChanged: (s: DiarySettings) => void }) {
  const session = useSession();
  const [open, setOpen] = React.useState(false);
  return (
    <div className="mb-5 flex flex-col gap-3 rounded-xl border bg-card px-4 py-3 shadow-soft sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <BellRing className="size-4" />
        </span>
        <div className="text-sm">
          <p className="font-medium">
            {settings.digestAt ? `Families get one message a day at ${clockLabel(settings.digestAt)}` : "Families get a message as soon as something is posted"}
          </p>
          <p className="text-muted-foreground">
            {settings.digestAt ? "Everything posted for their child that day, in one message. " : ""}
            {settings.askSeen ? "Parents tap Seen, and you see how many have." : "Parents aren't asked to tap Seen."}
          </p>
        </div>
      </div>
      {session.can("settings.manage") && (
        <Button variant="outline" size="sm" onClick={() => setOpen(true)} className="self-start sm:self-center">
          Change
        </Button>
      )}
      {open && <SettingsDialog settings={settings} onClose={() => setOpen(false)} onSaved={onChanged} />}
    </div>
  );
}

function SettingsDialog({ settings, onClose, onSaved }: { settings: DiarySettings; onClose: () => void; onSaved: (s: DiarySettings) => void }) {
  const [at, setAt] = React.useState(settings.digestAt ?? "");
  const [askSeen, setAskSeen] = React.useState(settings.askSeen);
  const [busy, setBusy] = React.useState(false);
  const times = [...new Set([...DIARY_DIGEST_TIMES, ...(settings.digestAt ? [settings.digestAt] : [])])].sort();
  const save = async () => {
    setBusy(true);
    try {
      const s = await api.put<DiarySettings>("/homework/settings", { digestAt: at || null, askSeen });
      onSaved(s);
      toast.success("Diary settings saved");
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>When families hear about the diary</DialogTitle>
          <DialogDescription>
            One message a day means fewer alerts on parents&apos; phones; the app shows each post as soon as it is made either way.
          </DialogDescription>
        </DialogHeader>
        <div className="mt-2 space-y-5">
          <Field label="Send the diary">
            <Select value={at} onChange={(e) => setAt(e.target.value)}>
              <option value="">As soon as something is posted</option>
              {times.map((t) => (
                <option key={t} value={t}>
                  Once a day at {clockLabel(t)}
                </option>
              ))}
            </Select>
          </Field>
          <label className="flex items-start justify-between gap-4">
            <span className="text-sm">
              <span className="font-medium">Ask parents to tap Seen</span>
              <span className="block text-muted-foreground">Each post shows how many of the section&apos;s families have seen it.</span>
            </span>
            <Switch checked={askSeen} onCheckedChange={setAskSeen} aria-label="Ask parents to tap Seen" />
          </label>
        </div>
        <DialogFooter className="mt-6">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* --------------------------------------------------------------- posting */

// as the app takes them: a photo, a PDF or a Word file, up to 10 MB each (the API checks both)
const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,.docx";
const MAX_FILES = 5;
type Attachment = { key: string; name: string; size: number; contentType: string; preview: string | null };

function PostDialog({ onClose, onPosted, digestAt }: { onClose: () => void; onPosted: () => void; digestAt: string | null }) {
  const today = indiaDay(new Date());
  const session = useSession();
  // a teacher posts only where they teach, or as class teacher; the office anywhere
  const own = session.me?.permissions["homework.post"] === "assigned";
  const structure = useApi<Structure>(own ? null : "/academics/structure");
  const mine = useApi<MyLessonDay>(own ? "/daily-log/mine" : null);
  const options = own ? ownOptions(mine.data) : null;
  const sections = options ? options.sections : sectionOptions(structure.data);
  const [kind, setKind] = React.useState<DiaryKind>("homework");
  const [sectionId, setSectionId] = React.useState("");
  const [subjectId, setSubjectId] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [details, setDetails] = React.useState("");
  const [dueOn, setDueOn] = React.useState(addDays(today, 1));
  const [files, setFiles] = React.useState<Attachment[]>([]);
  const [uploading, setUploading] = React.useState(0);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // the thumbnails are the picked photos themselves; let them go with the dialog
  const previews = React.useRef<string[]>([]);
  React.useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    const room = MAX_FILES - files.length - uploading;
    const picked = Array.from(list).slice(0, Math.max(room, 0));
    if (list.length > picked.length) toast.error(`Attach up to ${MAX_FILES} files.`);
    if (fileInput.current) fileInput.current.value = "";
    setUploading((n) => n + picked.length);
    for (const file of picked) {
      try {
        const a = await uploadFile("homework-attachment", file);
        const preview = a.contentType.startsWith("image/") ? URL.createObjectURL(file) : null;
        if (preview) previews.current.push(preview);
        setFiles((fs) => [...fs, { key: a.key, name: a.name ?? file.name, size: a.size, contentType: a.contentType, preview }]);
      } catch (x) {
        toast.error(`${file.name}: ${x instanceof Error && !(x as { status?: number }).status ? x.message : errorMessage(x)}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };
  const subjects = options
    ? (options.subjects.get(sectionId) ?? [])
    : (structure.data?.classes.find((c) => c.id === sections.find((s) => s.id === sectionId)?.classId)?.subjects ?? []).map((s) => ({
        id: s.subjectId,
        name: s.name,
      }));
  const noteOnly = !!options && kind !== "note" && sectionId !== "" && subjects.length === 0;
  // a note to the whole section is the class teacher's (anyone's, for the office)
  const canWhole = kind === "note" && (!options || options.classOf.has(sectionId));
  const wholeSection = canWhole && !subjectId;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sectionId) return setError("Pick a section.");
    if (!subjectId && !canWhole)
      return setError(noteOnly ? "You teach no subject here: post a note to the whole section." : "Pick a subject. A note can go to the whole section.");
    setBusy(true);
    setError(null);
    try {
      await api.post<HomeworkView>("/homework", {
        kind,
        sectionId,
        subjectId: subjectId || null,
        title,
        details: details || null,
        dueOn: kind === "homework" ? dueOn || null : null,
        attachments: files.map(({ key, name, size, contentType }) => ({ key, name, size, contentType })),
      });
      toast.success(`${DIARY_KIND_LABEL[kind]} posted`, {
        description: digestAt ? `Families see it in the app now, and hear at ${clockLabel(digestAt)}.` : "Families see it in the app now.",
      });
      onPosted();
    } catch (x) {
      setError(errorMessage(x));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Post to the diary</DialogTitle>
          <DialogDescription>For one section, with a photo or PDF if it helps. Teachers usually post from the app.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="mt-2 space-y-4">
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label="What it is">
            {(Object.keys(DIARY_KIND_LABEL) as DiaryKind[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground transition",
                  kind === k && "bg-card text-foreground shadow-soft",
                )}
              >
                {DIARY_KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Section">
              <SectionSelect
                sections={sections}
                value={sectionId}
                onChange={(id) => {
                  setSectionId(id);
                  setSubjectId("");
                }}
                showRoom={false}
                aria-label="Section"
              />
            </Field>
            <Field label="Subject">
              <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} disabled={!sectionId} aria-label="Subject">
                <option value="">{canWhole ? "Whole section" : "Pick a subject"}</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label={kind === "note" ? "Note" : kind === "classwork" ? "What was done in class" : "Homework"}>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              placeholder={
                kind === "note" ? "Bring art material on Monday" : kind === "classwork" ? "Fractions on the number line" : "Exercise 4.2, questions 1 to 6"
              }
              required
            />
          </Field>
          <Field label="Details (optional)">
            <Textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={3} maxLength={2000} />
          </Field>
          {kind === "homework" && (
            <Field label="Due">
              <Input type="date" value={dueOn} min={today} onChange={(e) => setDueOn(e.target.value)} className="sm:w-48" />
            </Field>
          )}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <div className="text-[13px] font-medium">
                Photos and files <span className="font-normal text-muted-foreground">· optional, up to {MAX_FILES}</span>
              </div>
              <input
                ref={fileInput}
                type="file"
                multiple
                accept={ACCEPT}
                className="hidden"
                aria-label="Attach photos or files"
                onChange={(e) => void addFiles(e.target.files)}
              />
              {(files.length > 0 || uploading > 0) && (
                <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={files.length + uploading >= MAX_FILES}>
                  {uploading ? <Loader2 className="animate-spin" /> : <Paperclip />} Attach
                </Button>
              )}
            </div>
            {files.length === 0 && !uploading ? (
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-4 text-sm text-muted-foreground transition hover:border-foreground/30 hover:text-foreground"
              >
                <Paperclip className="size-4" /> Add a photo of the worksheet, a PDF or a Word file
              </button>
            ) : (
              <ul className="space-y-2">
                {files.map((f) => (
                  <li key={f.key} className="flex items-center gap-3 rounded-xl border px-3 py-2">
                    {f.preview ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a local preview of the picked photo
                      <img src={f.preview} alt="" className="size-10 shrink-0 rounded-lg border object-cover" />
                    ) : (
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        {f.contentType.startsWith("image/") ? <ImageIcon className="size-4" /> : <FileText className="size-4" />}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{f.name}</span>
                      <span className="block text-xs text-muted-foreground">{fileSize(f.size)}</span>
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${f.name}`}
                      onClick={() => setFiles((fs) => fs.filter((x) => x.key !== f.key))}
                    >
                      <X />
                    </Button>
                  </li>
                ))}
                {uploading > 0 && (
                  <li className="flex items-center gap-3 rounded-xl border border-dashed px-3 py-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" /> Uploading {pluralize(uploading, "file", "files")}…
                  </li>
                )}
              </ul>
            )}
          </div>
          {wholeSection && <p className="text-sm text-muted-foreground">Goes to every family in the section, like a class teacher&apos;s note.</p>}
          {error && <Note tone="danger">{error}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={uploading > 0}>
              Post
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A teacher's own places to post: the sections and subjects they teach, and the sections they are class teacher of (notes only). */
function ownOptions(day: MyLessonDay | null | undefined) {
  const sections = new Map<string, SectionOption>();
  const subjects = new Map<string, { id: string; name: string }[]>();
  const add = (s: { id: string; label: string }) => {
    if (!sections.has(s.id)) sections.set(s.id, { id: s.id, label: s.label, classId: "", className: "Your sections", students: 0, capacity: null });
  };
  for (const t of day?.teaches ?? []) {
    add(t.section);
    subjects.set(t.section.id, [...(subjects.get(t.section.id) ?? []), t.subject]);
  }
  for (const s of day?.classTeacherOf ?? []) add(s);
  const classOf = new Set((day?.classTeacherOf ?? []).map((s) => s.id));
  return { sections: [...sections.values()].sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true })), subjects, classOf };
}

/* ------------------------------------------------------------------ a post */

function Item({ h, today, digestAt, onRemoved }: { h: HomeworkView; today: string; digestAt: string | null; onRemoved: () => void }) {
  const [removing, setRemoving] = React.useState(false);
  const soon = h.dueOn !== null && h.dueOn >= today && h.dueOn <= addDays(today, 1);
  return (
    <div className="group flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-start sm:gap-4 sm:px-5">
      <div className="flex shrink-0 items-center gap-2 sm:w-40">
        <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums">{h.section.label}</span>
        {h.subject ? (
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <SubjectDot name={h.subject.name} className="size-2" />
            <span className="truncate">{h.subject.name}</span>
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">Whole section</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {h.kind !== "homework" && <Badge tone={KIND_TONE[h.kind]}>{DIARY_KIND_LABEL[h.kind]}</Badge>}
          <span className="font-medium">{h.title}</span>
        </div>
        {h.details && <p className="mt-0.5 text-sm text-muted-foreground">{h.details}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>{h.setBy}</span>
          {h.fromLog && (
            <span className="inline-flex items-center gap-1">
              <BookMarked className="size-3" /> With the lesson
            </span>
          )}
          {!h.told && (
            <span className="inline-flex items-center gap-1 text-warning">
              <Clock className="size-3" /> Families hear {digestAt ? `at ${clockLabel(digestAt)}` : "shortly"}
            </span>
          )}
          {h.seen && (
            <span className="inline-flex items-center gap-1">
              <Eye className="size-3" /> Seen by {h.seen.families} of {pluralize(h.seen.of, "family", "families")}
            </span>
          )}
          {h.files.map((f) => (
            <a
              key={f.id}
              href={f.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-48 items-center gap-1 truncate text-primary hover:underline"
            >
              <Paperclip className="size-3 shrink-0" />
              <span className="truncate">{f.name ?? "Attachment"}</span>
            </a>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2 self-start">
        {h.dueOn && (
          <Badge tone={soon ? "warning" : h.dueOn < today ? "neutral" : "info"}>{dueLabel(h.dueOn, today).replace(/^\w/, (c) => c.toUpperCase())}</Badge>
        )}
        {h.mine && !h.fromLog && (
          <Button variant="ghost" size="icon" aria-label={`Remove ${h.title}`} onClick={() => setRemoving(true)} className="size-8 text-muted-foreground">
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Remove this post?"
        description={`"${h.title}" goes from ${h.section.label}'s diary in the app. Families who were already told keep that message.`}
        confirmLabel="Remove"
        onConfirm={async () => {
          await api.delete(`/homework/${h.id}`);
          toast.success("Removed from the diary");
          onRemoved();
        }}
      />
    </div>
  );
}
