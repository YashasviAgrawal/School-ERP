import { BookOpenCheck, CalendarClock, Eye, FileText, NotebookPen, StickyNote } from "lucide-react";
import { EN, type T } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type EntryView = {
  id: string;
  sectionLabel: string;
  subject: { id: string; name: string; color: string } | null;
  date: string;
  type: "homework" | "classwork" | "note";
  body: string;
  dueDate: string | null;
  postedBy: { id: string | null; name: string };
  createdAt: Date | string;
  editedAt: Date | string | null;
  files: { id: string; name: string; mimeType: string; size: number; url: string; isImage: boolean }[];
  seen: number;
  seenByMe?: boolean;
};

export const DIARY_STYLE = {
  homework: { label: "Homework", icon: NotebookPen, chip: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300" },
  classwork: { label: "Classwork", icon: BookOpenCheck, chip: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
  note: { label: "Note", icon: StickyNote, chip: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" },
} as const;

function dueText(due: string, today: string, t: T) {
  const diff = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (diff === 0) return t.diary.due.today;
  if (diff === 1) return t.diary.due.tomorrow;
  if (diff < 0) return t.diary.due.was(t.date(due, "dayMonth"));
  return t.diary.due.on(t.days.long[((new Date(`${due}T00:00:00Z`).getUTCDay() + 6) % 7) + 1], t.date(due, "dayMonth"));
}

/** One diary entry, for teachers (with "Seen by") and parents (with their own tick). */
export function EntryCard({
  e,
  today,
  timeZone,
  show = "subject",
  families,
  action,
  className,
  t = EN,
}: {
  e: EntryView;
  today: string;
  timeZone?: string;
  /** what to lead with: the subject (parents) or the class (teachers, office) */
  show?: "subject" | "class";
  families?: number;
  action?: React.ReactNode;
  className?: string;
  t?: T;
}) {
  const st = DIARY_STYLE[e.type];
  const images = e.files.filter((f) => f.isImage);
  const docs = e.files.filter((f) => !f.isImage);
  return (
    <article className={cn("rounded-2xl border bg-card p-4 shadow-soft", className)}>
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-semibold">
            {show === "class" && <span>{t.common.classLabel(e.sectionLabel)}</span>}
            {show === "class" && <span className="text-muted-foreground/50">·</span>}
            {e.subject ? (
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: e.subject.color }} />
                <span className="truncate">{e.subject.name}</span>
              </span>
            ) : (
              <span>{t.diary.fromClassTeacher}</span>
            )}
          </p>
        </div>
        <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", st.chip)}>
          <st.icon className="size-3" /> {t.diaryType[e.type]}
        </span>
        {action}
      </header>

      <p className="mt-2 whitespace-pre-wrap text-[15px] leading-relaxed text-foreground/90">{e.body}</p>

      {e.dueDate && (
        <p className={cn("mt-2.5 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium", e.dueDate <= today ? "bg-warning-soft text-warning" : "bg-muted text-foreground/80")}>
          <CalendarClock className="size-3.5" /> {dueText(e.dueDate, today, t)}
        </p>
      )}

      {images.length > 0 && (
        <div className={cn("mt-3 grid gap-1.5", images.length === 1 ? "grid-cols-1" : "grid-cols-3")}>
          {images.map((f) => (
            <a key={f.id} href={f.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs */}
              <img src={f.url} alt={f.name} loading="lazy" className={cn("w-full object-cover", images.length === 1 ? "max-h-72" : "aspect-square")} />
            </a>
          ))}
        </div>
      )}
      {docs.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {docs.map((f) => (
            <li key={f.id}>
              <a href={f.url} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition hover:bg-muted">
                <FileText className="size-4 shrink-0 text-danger" />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="text-xs text-muted-foreground">{Math.max(1, Math.round(f.size / 1024))} KB</span>
              </a>
            </li>
          ))}
        </ul>
      )}

      <footer className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>
          {show === "subject" ? `${e.postedBy.name} · ` : ""}
          {t.time(e.createdAt, timeZone)}
          {e.editedAt ? ` · ${t.diary.edited}` : ""}
        </span>
        {families !== undefined && (
          <span className="flex items-center gap-1">
            <Eye className="size-3.5" /> {t.diary.seenBy(e.seen, families)}
          </span>
        )}
      </footer>
    </article>
  );
}
