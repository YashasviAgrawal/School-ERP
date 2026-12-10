"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  BellRing,
  CalendarClock,
  Camera,
  Check,
  CircleAlert,
  Eye,
  FileText,
  GraduationCap,
  Info,
  Layers,
  ListChecks,
  Paperclip,
  School,
  Send,
  Siren,
  UserRound,
  Users,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Switch } from "@/components/ui/checkbox";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { NoticeBody } from "@/components/announcements/notice-card";
import { rosterAction, sendAnnouncementAction, updateAnnouncementAction } from "@/server/modules/announcements/actions";
import { addDays, zonedMoment } from "@/lib/dates";
import { shrinkImage } from "@/lib/shrink-image";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";

type Kind = "school" | "parents" | "staff" | "class" | "section" | "student";
type ClassChoice = { id: string; name: string; short: string; sections: { id: string; label: string; students: number }[] };
export type Choices = { school: boolean; classes: ClassChoice[] };
export type TeachingInfo = Record<string, { isClassTeacher: boolean; subjects: string[] }>;
type Existing = {
  id: string;
  title: string;
  body: string;
  urgent: boolean;
  needsAck: boolean;
  status: "sent" | "scheduled" | "withdrawn";
  scheduledFor: string | null;
  audience: { kind: Kind; ids: string[]; label: string };
  students?: { id: string; name: string; sectionId: string | null }[];
  file: { name: string; type: string; url: string } | null;
};

const KINDS: { kind: Kind; icon: LucideIcon; school: boolean }[] = [
  { kind: "school", icon: School, school: true },
  { kind: "parents", icon: UsersRound, school: true },
  { kind: "staff", icon: GraduationCap, school: true },
  { kind: "class", icon: Layers, school: true },
  { kind: "section", icon: Users, school: false },
  { kind: "student", icon: UserRound, school: false },
];

const TIME_CHIPS = ["07:30", "12:00", "16:00", "19:00"];

export function AnnouncementComposer({
  surface,
  choices,
  timeZone,
  today,
  sender,
  teaching,
  existing,
  preset,
  smsForUrgent,
  backHref,
}: {
  surface: "admin" | "teacher";
  choices: Choices;
  timeZone: string;
  today: string;
  sender: { name: string; label: string };
  teaching?: TeachingInfo;
  existing?: Existing;
  preset?: { kind?: Kind; ids?: string[] };
  smsForUrgent: boolean;
  backHref: string;
}) {
  const router = useRouter();
  const t = useT();
  const N = t.teacher.nt;
  const kinds = KINDS.filter((k) => choices.school || !k.school);
  const allSections = choices.classes.flatMap((c) => c.sections);
  const locked = existing?.status === "sent";
  const startKind = existing?.audience.kind ?? (preset?.kind && kinds.some((k) => k.kind === preset.kind) ? preset.kind : kinds[0].kind);

  const [kind, setKind] = React.useState<Kind>(startKind);
  const [classIds, setClassIds] = React.useState<string[]>(startKind === "class" ? (existing?.audience.ids ?? preset?.ids ?? []) : []);
  const [sectionIds, setSectionIds] = React.useState<string[]>(
    startKind === "section" ? (existing?.audience.ids ?? preset?.ids ?? []) : !choices.school && allSections.length === 1 ? [allSections[0].id] : [],
  );
  const [picked, setPicked] = React.useState<Map<string, { name: string; sectionId: string | null }>>(() => new Map((existing?.students ?? []).map((s) => [s.id, { name: s.name, sectionId: s.sectionId }])));
  const [rosterSection, setRosterSection] = React.useState<string>(allSections[0]?.id ?? "");
  const [roster, setRoster] = React.useState<{ sectionId: string; list: { id: string; name: string; rollNumber: number | null }[] } | null>(null);
  const [rosterLoading, startRoster] = React.useTransition();

  const [title, setTitle] = React.useState(existing?.title ?? "");
  const [body, setBody] = React.useState(existing?.body ?? "");
  const [urgent, setUrgent] = React.useState(existing?.urgent ?? false);
  const [needsAck, setNeedsAck] = React.useState(existing?.needsAck ?? false);
  const scheduled = existing?.scheduledFor ? new Date(existing.scheduledFor) : null;
  const [later, setLater] = React.useState(!!scheduled && existing?.status === "scheduled");
  // the clock, read when the schedule is touched (not on every render)
  const [now, setNow] = React.useState(() => Date.now());
  const [date, setDate] = React.useState(scheduled ? new Intl.DateTimeFormat("en-CA", { timeZone }).format(scheduled) : addDays(today, 1));
  const [time, setTime] = React.useState(scheduled ? new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(scheduled) : "07:30");

  const [file, setFile] = React.useState<{ file: File; preview: string | null } | null>(null);
  const [keepFile, setKeepFile] = React.useState(!!existing?.file);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const [confirm, setConfirm] = React.useState(false);
  const [preview, setPreview] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const photoRef = React.useRef<HTMLInputElement>(null);

  // free the photo preview when it is replaced or the form goes away
  const previewUrl = file?.preview;
  React.useEffect(() => () => void (previewUrl && URL.revokeObjectURL(previewUrl)), [previewUrl]);

  const loadRoster = (sectionId: string) => {
    setRosterSection(sectionId);
    if (!sectionId) return;
    startRoster(async () => {
      const res = await rosterAction(surface, sectionId);
      if (res.ok) setRoster({ sectionId, list: res.data });
      else toast.error(res.error.message);
    });
  };

  const pickKind = (k: Kind) => {
    setKind(k);
    if (k === "staff") setNeedsAck(false);
    if (k === "student" && !roster && rosterSection) loadRoster(rosterSection);
  };

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const ids = kind === "class" ? classIds : kind === "section" ? sectionIds : kind === "student" ? [...picked.keys()] : [];
  const needsIds = kind === "class" || kind === "section" || kind === "student";

  // who it reaches, roughly, for the summary bar
  const sectionSize = new Map(allSections.map((s) => [s.id, s.students]));
  const allStudents = allSections.reduce((n, s) => n + s.students, 0);
  const reach =
    kind === "school"
      ? N.reachSchool(allStudents)
      : kind === "parents"
        ? N.reachParents(allStudents)
        : kind === "staff"
          ? N.reachStaff
          : kind === "class"
            ? N.reachParents(choices.classes.filter((c) => classIds.includes(c.id)).reduce((n, c) => n + c.sections.reduce((m, s) => m + s.students, 0), 0))
            : kind === "section"
              ? N.reachParents(sectionIds.reduce((n, id) => n + (sectionSize.get(id) ?? 0), 0))
              : N.reachStudents(picked.size);
  const audienceName =
    kind === "school"
      ? N.audWhole
      : kind === "parents"
        ? N.audParents
        : kind === "staff"
          ? N.audStaff
          : kind === "class"
            ? choices.classes
                .filter((c) => classIds.includes(c.id))
                .map((c) => c.name)
                .join(", ")
            : kind === "section"
              ? allSections
                  .filter((s) => sectionIds.includes(s.id))
                  .map((s) => s.label)
                  .join(", ")
              : [...picked.values()]
                  .slice(0, 2)
                  .map((p) => p.name)
                  .join(", ") + (picked.size > 2 ? N.andMore(picked.size - 2) : "");

  // what parents will read under the sender's name
  const senderLabel = (() => {
    if (surface === "admin" || !teaching) return sender.label;
    const secs = kind === "section" ? sectionIds : kind === "student" ? [...new Set([...picked.values()].map((p) => p.sectionId).filter((x): x is string => !!x))] : [];
    if (secs.length === 1 && teaching[secs[0]]?.isClassTeacher) return `Class teacher, ${allSections.find((s) => s.id === secs[0])?.label}`;
    const subjects = [...new Set(secs.flatMap((s) => teaching[s]?.subjects ?? []))].sort();
    return subjects.length ? `${subjects.slice(0, 3).join(", ")} teacher` : "Teacher";
  })();

  const sendAt = later && !locked ? zonedMoment(date, time, timeZone) : null;
  const tooSoon = !!sendAt && sendAt.getTime() < now + 2 * 60_000;
  const ready = title.trim().length >= 3 && body.trim().length >= 5 && (!needsIds || ids.length > 0) && !tooSoon;

  const addFile = async (list: FileList | null) => {
    const f = list?.[0];
    if (!f) return;
    if (!/^image\/|^application\/pdf$/.test(f.type)) return toast.error(N.notPhoto(f.name));
    const small = await shrinkImage(f);
    if (small.size > 10 * 1024 * 1024) return toast.error(t.teacher.dy.tooBig(f.name));
    setFile({ file: small, preview: small.type.startsWith("image/") ? URL.createObjectURL(small) : null });
    setKeepFile(false);
  };

  const send = async () => {
    setError(null);
    const form = new FormData();
    form.set(
      "payload",
      JSON.stringify({
        title,
        body,
        audience: { kind, ids },
        urgent,
        needsAck,
        scheduledFor: sendAt ? sendAt.toISOString() : null,
        removeFile: !!existing?.file && !keepFile && !file,
      }),
    );
    if (file) form.set("file", file.file);
    if (existing) {
      const res = await updateAnnouncementAction(surface, existing.id, form);
      if (!res.ok) return res;
      toast.success(N.updated, { description: locked ? N.updatedHint : undefined });
    } else {
      const res = await sendAnnouncementAction(surface, form);
      if (!res.ok) return res;
      const { scheduledFor, recipients } = res.data;
      if (scheduledFor) toast.success(N.scheduledToast, { description: N.goesOut(t.date(new Date(scheduledFor), "weekday"), t.time(scheduledFor, timeZone)) });
      else toast.success(N.sent, { description: N.delivered(recipients) });
    }
    router.push(backHref);
    router.refresh();
    return { ok: true as const, data: null };
  };

  const submit = () =>
    start(async () => {
      const res = await send();
      if (!res.ok) setError(res.error.message);
    });

  const onSend = () => {
    // a big or loud notice gets one more look before it goes
    if (!existing && !later && (urgent || kind === "school" || kind === "parents")) setConfirm(true);
    else submit();
  };

  const chip = (on: boolean) =>
    cn("rounded-full border px-3 py-1.5 text-sm font-medium transition active:scale-95 disabled:opacity-50", on ? "border-primary bg-primary text-primary-foreground shadow-soft" : "bg-card hover:bg-muted");

  const shownFile = file ? { name: file.file.name, type: file.file.type, url: file.preview ?? "" } : keepFile ? existing?.file : null;
  const previewNotice = { id: "preview", title, body, urgent, needsAck, publishedAt: null, senderName: sender.name, senderLabel, file: shownFile ?? null };
  const mobile = surface === "teacher";
  const sendLabel = existing ? N.save : later ? N.schedule : N.sendNow;

  return (
    <div className={cn(mobile ? "space-y-5 pb-28" : "grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]")}>
      <div className="space-y-5">
        {locked && (
          <p className="flex items-start gap-2.5 rounded-2xl border border-info/30 bg-info-soft/60 px-4 py-3 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-info" />
            <span>
              {N.lockedA}
              <b>{existing!.audience.label}</b>
              {N.lockedB}
            </span>
          </p>
        )}

        {/* 1 · audience */}
        <Step n={1} title={N.step1} done={!needsIds || ids.length > 0} mobile={mobile}>
          {locked ? (
            <p className="text-sm font-medium">{existing!.audience.label}</p>
          ) : (
            <>
              <div className={cn("grid gap-2", mobile ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3")} role="radiogroup" aria-label={N.audience}>
                {kinds.map((k) => (
                  <button
                    key={k.kind}
                    type="button"
                    role="radio"
                    aria-checked={kind === k.kind}
                    onClick={() => pickKind(k.kind)}
                    className={cn(
                      "flex items-start gap-2.5 rounded-xl border p-3 text-left transition active:scale-[0.98]",
                      kind === k.kind ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "bg-card hover:bg-muted/60",
                    )}
                  >
                    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", kind === k.kind ? "bg-primary text-primary-foreground" : "bg-muted text-foreground/70")}>
                      <k.icon className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{!choices.school && k.kind === "section" ? t.nav.myClasses : N.kinds[k.kind][0]}</span>
                      <span className="block text-xs leading-snug text-muted-foreground">{N.kinds[k.kind][1]}</span>
                    </span>
                  </button>
                ))}
              </div>

              {kind === "class" && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {choices.classes.map((c) => (
                    <button key={c.id} type="button" onClick={() => setClassIds((l) => toggle(l, c.id))} className={chip(classIds.includes(c.id))} aria-pressed={classIds.includes(c.id)}>
                      {c.name}
                    </button>
                  ))}
                </div>
              )}

              {kind === "section" && (
                <div className="mt-4 space-y-3">
                  {choices.classes.map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center gap-2">
                      {choices.school && <span className="w-20 shrink-0 text-xs font-medium text-muted-foreground">{c.name}</span>}
                      {c.sections.map((s) => (
                        <button key={s.id} type="button" onClick={() => setSectionIds((l) => toggle(l, s.id))} className={chip(sectionIds.includes(s.id))} aria-pressed={sectionIds.includes(s.id)}>
                          {s.label}
                          <span className="ml-1 text-xs opacity-70">{s.students}</span>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {kind === "student" && (
                <div className="mt-4 space-y-3">
                  <Select value={rosterSection} onChange={(e) => loadRoster(e.target.value)} aria-label={t.teacher.dy.cls}>
                    {allSections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {t.common.classLabel(s.label)}
                      </option>
                    ))}
                  </Select>
                  <div className="max-h-72 overflow-y-auto rounded-xl border">
                    {rosterLoading || !roster || roster.sectionId !== rosterSection ? (
                      <p className="p-4 text-sm text-muted-foreground">{rosterLoading ? N.loading : N.pickClass}</p>
                    ) : !roster.list.length ? (
                      <p className="p-4 text-sm text-muted-foreground">{N.noStudents}</p>
                    ) : (
                      <ul className="divide-y">
                        {roster.list.map((s) => {
                          const on = picked.has(s.id);
                          return (
                            <li key={s.id}>
                              <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm transition hover:bg-muted/60">
                                <Checkbox
                                  checked={on}
                                  onCheckedChange={() =>
                                    setPicked((m) => {
                                      const next = new Map(m);
                                      if (on) next.delete(s.id);
                                      else next.set(s.id, { name: s.name, sectionId: roster.sectionId });
                                      return next;
                                    })
                                  }
                                />
                                <span className="w-7 text-xs tabular-nums text-muted-foreground">{s.rollNumber ?? "–"}</span>
                                <span className="flex-1 font-medium">{s.name}</span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                  {picked.size > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {[...picked].map(([id, { name }]) => (
                        <span key={id} className="flex items-center gap-1 rounded-full bg-primary/10 py-1 pl-3 pr-1 text-xs font-medium text-primary">
                          {name}
                          <button
                            type="button"
                            aria-label={t.teacher.dy.remove(name)}
                            onClick={() =>
                              setPicked((m) => {
                                const next = new Map(m);
                                next.delete(id);
                                return next;
                              })
                            }
                            className="flex size-5 items-center justify-center rounded-full hover:bg-primary/15"
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </Step>

        {/* 2 · message */}
        <Step n={2} title={N.step2} done={title.trim().length >= 3 && body.trim().length >= 5} mobile={mobile}>
          <div className="space-y-3">
            <div>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={N.titlePh} className="h-11 text-base font-medium" aria-label={N.title} />
              <p className="mt-1 text-right text-[11px] text-muted-foreground">{title.length}/120</p>
            </div>
            <div>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={4000}
                rows={mobile ? 6 : 8}
                placeholder={N.bodyPh}
                aria-label={N.message}
              />
              <p className="mt-1 text-right text-[11px] text-muted-foreground">{body.length}/4000</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {shownFile ? (
                <span className="flex items-center gap-2 rounded-xl border bg-card py-1.5 pl-2 pr-1.5 text-sm">
                  {shownFile.type.startsWith("image/") && shownFile.url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a local preview or a signed link
                    <img src={shownFile.url} alt="" className="size-8 rounded-md object-cover" />
                  ) : (
                    <FileText className="size-4 text-danger" />
                  )}
                  <span className="max-w-48 truncate">{shownFile.name}</span>
                  <button
                    type="button"
                    aria-label={N.removeFile}
                    onClick={() => {
                      setFile(null);
                      setKeepFile(false);
                    }}
                    className="flex size-6 items-center justify-center rounded-full hover:bg-muted"
                  >
                    <X className="size-3.5" />
                  </button>
                </span>
              ) : (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => photoRef.current?.click()}>
                    <Camera /> {N.photo}
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                    <Paperclip /> {N.pdf}
                  </Button>
                  <span className="text-xs text-muted-foreground">{N.fileHint}</span>
                </>
              )}
              <input ref={photoRef} type="file" accept="image/*" hidden onChange={(e) => (void addFile(e.target.files), (e.target.value = ""))} />
              <input ref={fileRef} type="file" accept="application/pdf,image/*" hidden onChange={(e) => (void addFile(e.target.files), (e.target.value = ""))} />
            </div>
          </div>
        </Step>

        {/* 3 · options */}
        <Step n={3} title={N.step3} done mobile={mobile}>
          <div className="divide-y rounded-xl border">
            <Toggle
              icon={Siren}
              tone="text-danger bg-danger-soft"
              title={N.urgent}
              text={N.urgentHint(smsForUrgent && kind !== "staff")}
              checked={urgent}
              onChange={setUrgent}
              disabled={locked}
            />
            <Toggle
              icon={ListChecks}
              tone="text-primary bg-primary/10"
              title={N.ack}
              text={N.ackHint}
              checked={needsAck}
              onChange={setNeedsAck}
              disabled={locked || kind === "staff"}
            />
            <div className="p-3.5">
              <div className="flex items-start gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-info-soft text-info">
                  <CalendarClock className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{N.when}</p>
                  <div className="mt-2 inline-grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label={N.when}>
                    {[
                      { v: false, label: N.sendNow },
                      { v: true, label: N.schedule },
                    ].map((o) => (
                      <button
                        key={o.label}
                        type="button"
                        role="radio"
                        aria-checked={later === o.v}
                        disabled={locked}
                        onClick={() => (setLater(o.v), setNow(Date.now()))}
                        className={cn("rounded-lg px-4 py-1.5 text-sm font-medium transition disabled:opacity-50", later === o.v ? "bg-card shadow-soft" : "text-muted-foreground")}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                  {later && !locked && (
                    <div className="mt-3 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Input type="date" value={date} min={today} max={addDays(today, 60)} onChange={(e) => e.target.value && (setDate(e.target.value), setNow(Date.now()))} className="h-9 w-40" aria-label={t.teacher.dy.date} />
                        <Input type="time" value={time} onChange={(e) => e.target.value && (setTime(e.target.value), setNow(Date.now()))} className="h-9 w-32" aria-label={N.time} />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {TIME_CHIPS.map((v, i) => (
                          <button key={v} type="button" onClick={() => (setTime(v), setNow(Date.now()))} className={cn(chip(time === v), "px-2.5 py-1 text-xs")}>
                            {N.timeChips[i]}
                          </button>
                        ))}
                      </div>
                      <p className={cn("text-xs", tooSoon ? "text-danger" : "text-muted-foreground")}>
                        {tooSoon ? N.tooSoon : N.goesOut(t.date(date, "weekday"), t.time(sendAt!, timeZone))}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </Step>

        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-sm text-danger">
            <CircleAlert className="mt-0.5 size-4 shrink-0" /> {error}
          </p>
        )}

        {/* summary + send */}
        {mobile ? (
          <div className="fixed inset-x-0 z-30 border-t bg-background/95 px-4 py-3 backdrop-blur" style={{ bottom: "calc(env(safe-area-inset-bottom) + 64px)" }}>
            <div className="mx-auto flex max-w-lg items-center gap-2">
              <Button variant="outline" className="h-12" onClick={() => setPreview(true)} aria-label={N.preview}>
                <Eye />
              </Button>
              <Button className="h-12 flex-1 text-base" onClick={onSend} loading={pending} disabled={!ready}>
                {later && !locked ? <CalendarClock /> : <Send />} {sendLabel}
              </Button>
            </div>
          </div>
        ) : (
          <div className="sticky bottom-4 z-10 flex items-center gap-4 rounded-2xl border bg-card/95 p-3 pl-4 shadow-lifted backdrop-blur">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{locked ? existing!.audience.label : needsIds && !ids.length ? "Pick who should get it" : audienceName}</p>
              <p className="truncate text-xs text-muted-foreground">{locked ? "Already sent" : needsIds && !ids.length ? "Choose an audience above" : reach}</p>
            </div>
            <Button size="lg" onClick={onSend} loading={pending} disabled={!ready}>
              {later && !locked ? <CalendarClock /> : <Send />} {sendLabel}
            </Button>
          </div>
        )}
      </div>

      {/* live preview */}
      {mobile ? (
        <Sheet open={preview} onOpenChange={setPreview}>
          <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-3xl p-4">
            <SheetTitle className="mb-3 text-base">{N.parentsSee}</SheetTitle>
            <NoticeBody n={previewNotice} when={N.justNow} t={t} />
          </SheetContent>
        </Sheet>
      ) : (
        <aside className="self-start lg:sticky lg:top-20">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <Eye className="size-3.5" /> Preview
          </p>
          <div className="rounded-[2rem] border bg-muted/40 p-3">
            <NoticeBody n={previewNotice} when="Just now" />
            <div className="mt-3 flex items-center gap-2 rounded-2xl bg-card px-3 py-2.5 text-xs shadow-soft">
              <BellRing className={cn("size-4 shrink-0", urgent ? "text-danger" : "text-primary")} />
              <span className="min-w-0 flex-1 truncate">
                <b>{urgent ? `Urgent: ${title || "Your title"}` : title || "Your title"}</b>
                <span className="text-muted-foreground"> · {senderLabel}</span>
              </span>
            </div>
            <p className="mt-2 px-1 text-[11px] text-muted-foreground">The alert on parents&apos; phones. Parents who chose Hindi get the alert in Hindi; the notice is shown as you wrote it.</p>
          </div>
        </aside>
      )}

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        tone={urgent ? "danger" : "default"}
        icon={urgent ? <Siren /> : <Send />}
        title={urgent ? N.confirmUrgent : N.confirmTo(audienceName)}
        description={N.confirmHint(reach, urgent && smsForUrgent && kind !== "staff")}
        confirmLabel={
          <>
            <Check /> {N.sendNow}
          </>
        }
        onConfirm={send}
      />
    </div>
  );
}

function Step({ n, title, done, mobile, children }: { n: number; title: string; done: boolean; mobile: boolean; children: React.ReactNode }) {
  return (
    <section className={cn("rounded-2xl border bg-card shadow-soft", mobile ? "p-4" : "p-5")}>
      <h2 className="mb-3 flex items-center gap-2.5 text-[15px] font-semibold">
        <span className={cn("flex size-6 items-center justify-center rounded-full text-xs font-bold", done ? "bg-success text-white" : "bg-primary/10 text-primary")}>
          {done ? <Check className="size-3.5" strokeWidth={3} /> : n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Toggle({
  icon: Icon,
  tone,
  title,
  text,
  checked,
  onChange,
  disabled,
}: {
  icon: LucideIcon;
  tone: string;
  title: string;
  text: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const id = React.useId();
  return (
    <label htmlFor={id} className={cn("flex cursor-pointer items-start gap-3 p-3.5", disabled && "cursor-not-allowed opacity-60")}>
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", tone)}>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs leading-snug text-muted-foreground">{text}</span>
      </span>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </label>
  );
}
