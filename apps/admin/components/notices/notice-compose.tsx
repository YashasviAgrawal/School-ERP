"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, BellRing, CalendarClock, FileText, ImageIcon, Loader2, MessageSquareText, Paperclip, Save, Send, Siren, Smartphone, X } from "lucide-react";
import {
  CHANNEL_RULE_LABEL,
  NOTICE_TAGS,
  NoticeInput,
  type AudiencePreview,
  type NoticeDetail,
  type NoticeOptions,
  type NoticeTag,
  type NotifySettingsView,
} from "@erp/contracts";
import { Button, Card, Field, Input, PageHeader, Skeleton, Switch, Textarea, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { fileSize, uploadFile } from "@/lib/files";
import { formatDateTime } from "@/lib/format";
import { useDraft } from "@/lib/drafts";
import { apiFieldErrors, check, type FieldErrors } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { DraftNote } from "../draft-note";
import { ErrorState, RequirePermission } from "../page-state";
import { AudiencePicker, audienceBody, nothingPicked as nonePicked, type AudienceDraft } from "./audience-picker";
import { TAG_TONE, fromLocalInput, toLocalInput } from "./shared";

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,.docx";
const MAX_FILES = 5;

export function NoticeCompose({ id }: { id?: string }) {
  return (
    <RequirePermission permission={["notices.send_school", "notices.send_own"]}>
      <Compose id={id} />
    </RequirePermission>
  );
}

function Compose({ id }: { id?: string }) {
  const { can } = useSession();
  const options = useApi<NoticeOptions>("/notices/options");
  const existing = useApi<NoticeDetail>(id ? `/notices/${id}` : null);
  const settings = useApi<NotifySettingsView>(can("notices.send_school") || can("settings.manage") ? "/notices/settings" : null);

  const back = (
    <Link href={id ? `/notices/${id}` : "/notices"} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" /> {id ? "The notice" : "Notices"}
    </Link>
  );

  if (options.error || existing.error)
    return <ErrorState error={options.error ?? existing.error} onRetry={() => (options.error ? options.reload() : existing.reload())} />;
  if (!options.data || (id && !existing.data)) {
    return (
      <div>
        {back}
        <Skeleton className="mb-6 h-12 w-72" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <Skeleton className="h-[520px]" />
          <Skeleton className="h-80" />
        </div>
      </div>
    );
  }
  if (existing.data && !existing.data.canEdit) {
    return (
      <div>
        {back}
        <Note tone="warning" title="This notice can't be changed">
          It has already gone out (or was written by someone else). Duplicate it from its page to send a corrected one.
        </Note>
      </div>
    );
  }
  return <ComposeForm key={id ?? "new"} back={back} options={options.data} existing={existing.data} settings={settings.data} />;
}

type Attachment = { fileId?: string; key?: string; name: string; size: number; contentType: string };

/**
 * What the browser keeps of a notice being written, until it is saved or
 * sent: the words and choices (files picked and not saved aren't kept).
 * `stamp` is when the saved notice last changed, so typing over an older
 * copy of it isn't brought back over someone else's newer save.
 */
type ComposeDraft = {
  stamp: string | null;
  title: string;
  body: string;
  tag: NoticeTag;
  urgent: boolean;
  needsAck: boolean;
  audience: AudienceDraft;
  when: "now" | "later";
  sendAt: string;
  files: number;
};

function ComposeForm({
  back,
  options,
  existing,
  settings,
}: {
  back: React.ReactNode;
  options: NoticeOptions;
  existing?: NoticeDetail;
  settings?: NotifySettingsView;
}) {
  const router = useRouter();
  const [title, setTitle] = React.useState(existing?.title ?? "");
  const [body, setBody] = React.useState(existing?.body ?? "");
  const [tag, setTag] = React.useState<NoticeTag>(existing?.tag ?? "general");
  const [urgent, setUrgent] = React.useState(existing?.urgent ?? false);
  const [needsAck, setNeedsAck] = React.useState(existing?.needsAck ?? false);
  const [audience, setAudience] = React.useState<AudienceDraft>(() => {
    const a = existing?.audience;
    return a
      ? {
          to: a.to,
          classIds: a.classIds,
          sectionIds: a.sectionIds,
          roleIds: a.roleIds,
          pick: existing.students.length ? "students" : a.classIds.length + a.sectionIds.length > 0 ? "classes" : "all",
          students: existing.students,
        }
      : { to: ["parents"], classIds: [], sectionIds: [], roleIds: [], pick: "all", students: [] };
  });
  const [files, setFiles] = React.useState<Attachment[]>(() =>
    (existing?.files ?? []).map((f) => ({ fileId: f.id, name: f.name ?? "Attachment", size: f.size, contentType: f.contentType })),
  );
  const [uploading, setUploading] = React.useState(0);
  const [when, setWhen] = React.useState<"now" | "later">(existing?.status === "scheduled" ? "later" : "now");
  const [sendAt, setSendAt] = React.useState(() =>
    existing?.sendAt ? toLocalInput(new Date(existing.sendAt)) : toLocalInput(new Date(Math.ceil((Date.now() + 18 * 3600_000) / 3600_000) * 3600_000)),
  );
  // the earliest time the picker offers: five minutes from when the form opened
  const [minAt] = React.useState(() => toLocalInput(new Date(Date.now() + 5 * 60_000)));
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState<"draft" | "send" | null>(null);
  const [confirming, setConfirming] = React.useState(false);
  const [savedId, setSavedId] = React.useState(existing?.id ?? null);
  const fileInput = React.useRef<HTMLInputElement>(null);

  // what was typed here and not saved, brought back once
  const drafted = useDraft<ComposeDraft>(`notice:${existing?.id ?? "new"}`);
  const stamp = existing?.updatedAt ?? null;
  const [took, setTook] = React.useState(false);
  const [restored, setRestored] = React.useState<{ savedAt: string; files: number; json: string } | null>(null);
  if (drafted.ready && !took) {
    setTook(true);
    const d = drafted.found;
    if (d && d.data.stamp === stamp) {
      const sections = new Set(options.classes.flatMap((c) => c.sections.map((x) => x.id)));
      const classes = new Set(options.classes.map((c) => c.id));
      const roles = new Set(options.roles.map((r) => r.id));
      const a = d.data.audience;
      setTitle(d.data.title);
      setBody(d.data.body);
      setTag(d.data.tag);
      setUrgent(d.data.urgent);
      setNeedsAck(d.data.needsAck);
      setAudience({
        ...a,
        pick: options.scope === "school" || a.pick !== "students" ? a.pick : "all",
        students: options.scope === "school" ? a.students : [],
        to: a.to.filter((x) => options.to.includes(x)),
        classIds: a.classIds.filter((x) => classes.has(x)),
        sectionIds: a.sectionIds.filter((x) => sections.has(x)),
        roleIds: a.roleIds.filter((x) => roles.has(x)),
      });
      setWhen(d.data.when);
      setSendAt(d.data.sendAt);
      setRestored({ savedAt: d.savedAt, files: d.data.files, json: JSON.stringify(d.data) });
    } else if (d) drafted.drop();
  }
  const newFiles = files.filter((f) => !f.fileId).length;
  const current: ComposeDraft = { stamp, title, body, tag, urgent, needsAck, audience, when, sendAt, files: newFiles };
  const currentJson = JSON.stringify(current);
  // the form as it opened, so opening and leaving it keeps nothing
  const [opened] = React.useState(currentJson);
  const keepDraft = drafted.save;
  React.useEffect(() => {
    if (!took) return;
    const json = currentJson;
    if (restored && json === restored.json) return;
    const unchanged = json === opened && !restored;
    keepDraft(unchanged ? null : (JSON.parse(json) as ComposeDraft));
  }, [took, currentJson, opened, restored, keepDraft]);

  const discard = () => {
    drafted.drop();
    setRestored(null);
    setTitle(existing?.title ?? "");
    setBody(existing?.body ?? "");
    setTag(existing?.tag ?? "general");
    setUrgent(existing?.urgent ?? false);
    setNeedsAck(existing?.needsAck ?? false);
    const o = JSON.parse(opened) as ComposeDraft;
    setAudience(o.audience);
    setWhen(o.when);
    setSendAt(o.sendAt);
    setErrors({});
  };

  const nothingPicked = nonePicked(audience);

  // who it reaches, checked with the API a moment after each change
  const audienceKey = JSON.stringify(audienceBody(audience));
  const [preview, setPreview] = React.useState<{ key: string; data?: AudiencePreview; error?: string } | null>(null);
  React.useEffect(() => {
    if (!audience.to.length || nothingPicked) return;
    let stale = false;
    const t = setTimeout(() => {
      api
        .post<AudiencePreview>("/notices/preview", JSON.parse(audienceKey))
        .then((data) => !stale && setPreview({ key: audienceKey, data }))
        .catch((e) => !stale && setPreview({ key: audienceKey, error: errorMessage(e) }));
    }, 350);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [audienceKey, audience.to.length, nothingPicked]);
  const reach = preview?.data && preview.key === audienceKey ? preview.data : null;
  const counting = !nothingPicked && audience.to.length > 0 && preview?.key !== audienceKey;

  const payload = () => ({
    title,
    body,
    tag,
    urgent,
    needsAck,
    audience: audienceBody(audience),
    attachments: files.map((f) => (f.fileId ? { fileId: f.fileId } : { key: f.key!, contentType: f.contentType, size: f.size, name: f.name })),
  });

  const validate = () => {
    const r = check(NoticeInput, payload());
    const errs: FieldErrors = r.ok ? {} : r.errors;
    if (nothingPicked)
      errs["audience.classIds"] =
        audience.pick === "students"
          ? "Pick at least one student, or choose the whole school."
          : "Pick at least one class or section, or choose the whole school.";
    if (when === "later") {
      const t = new Date(fromLocalInput(sendAt)).getTime();
      if (!sendAt || Number.isNaN(t)) errs.sendAt = "Pick a date and time.";
      else if (t < Date.now() + 5 * 60_000) errs.sendAt = "Pick a time at least 5 minutes from now, or send it now.";
      else if (t > Date.now() + 60 * 86_400_000) errs.sendAt = "Schedule a notice within the next 60 days.";
    }
    setErrors(errs);
    if (Object.keys(errs).length) {
      toast.error("A few things to fix before it can go");
      return false;
    }
    return true;
  };

  /** Create or update; the notice keeps its id after the first save. */
  const save = async () => {
    const n = savedId ? await api.put<NoticeDetail>(`/notices/${savedId}`, payload()) : await api.post<NoticeDetail>("/notices", payload());
    setSavedId(n.id);
    setFiles(n.files.map((f) => ({ fileId: f.id, name: f.name ?? "Attachment", size: f.size, contentType: f.contentType })));
    return n;
  };

  const fail = (e: unknown) => {
    const fields = apiFieldErrors(e);
    if (fields) setErrors(fields);
    toast.error(errorMessage(e));
  };

  const saveDraft = async () => {
    if (!validate()) return;
    setBusy("draft");
    try {
      const n = await save();
      drafted.drop();
      toast.success(n.status === "scheduled" ? "Changes saved. It still goes out as scheduled." : "Saved as a draft");
      router.push(`/notices/${n.id}`);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const send = async () => {
    try {
      const n = await save();
      const sent = await api.post<NoticeDetail>(`/notices/${n.id}/send`, when === "later" ? { sendAt: fromLocalInput(sendAt) } : {});
      drafted.drop();
      toast.success(
        sent.status === "scheduled" && sent.sendAt
          ? `Scheduled for ${formatDateTime(sent.sendAt)}`
          : `Sent to ${sent.counts.total.toLocaleString("en-IN")} ${sent.counts.total === 1 ? "person" : "people"}`,
      );
      router.push(`/notices/${n.id}`);
    } catch (e) {
      fail(e);
      throw e;
    }
  };

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    const room = MAX_FILES - files.length;
    const picked = Array.from(list).slice(0, room);
    if (list.length > room) toast.error(`Attach up to ${MAX_FILES} files.`);
    setUploading((n) => n + picked.length);
    for (const file of picked) {
      try {
        const a = await uploadFile("notice-attachment", file);
        setFiles((fs) => [...fs, { key: a.key, name: a.name ?? file.name, size: a.size, contentType: a.contentType }]);
      } catch (e) {
        toast.error(e instanceof Error && !(e as { status?: number }).status ? e.message : errorMessage(e));
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (fileInput.current) fileInput.current.value = "";
  };

  const rules = settings ? (urgent ? settings.settings.urgent : settings.settings.notice) : null;
  const total = reach?.total ?? 0;
  const disabled = busy !== null || uploading > 0;
  const editingScheduled = existing?.status === "scheduled";

  return (
    <div>
      {back}
      <PageHeader
        eyebrow="Announcements"
        title={existing ? "Edit the announcement" : "Send an announcement"}
        description={
          editingScheduled && existing?.sendAt
            ? `Scheduled for ${formatDateTime(existing.sendAt)}. Changes apply to what goes out.`
            : "Pick who it's for, write it, and send it now or at a time. Everyone gets it in the app; you'll see who has read it."
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          {restored && <DraftNote savedAt={restored.savedAt} files={restored.files} onDiscard={discard} />}
          <Card className="p-5 sm:p-6">
            <SectionTitle n={1} title="Who it's for" />
            <AudiencePicker
              options={options}
              value={audience}
              onChange={setAudience}
              error={errors["audience.to"] ?? (nothingPicked ? errors["audience.classIds"] : undefined) ?? errors["audience.studentIds"]}
            />
          </Card>

          <Card className="space-y-5 p-5 sm:p-6">
            <SectionTitle n={2} title="The notice" />
            <Field label="Title" required error={errors.title} hint={`${title.trim().length}/150`}>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} placeholder="School closed on Friday for Diwali" />
            </Field>
            <Field label="Notice" required error={errors.body} hint={`${body.trim().length.toLocaleString("en-IN")}/5,000 · line breaks are kept`}>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={5000}
                rows={8}
                placeholder={"Dear parents,\n\nThe school will remain closed on …"}
              />
            </Field>

            <div>
              <div className="mb-2 text-[13px] font-medium">Kind</div>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Kind">
                {(Object.keys(NOTICE_TAGS) as NoticeTag[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={tag === t}
                    onClick={() => setTag(t)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium transition",
                      tag === t ? cn(TAG_TONE[t], "border-transparent ring-2 ring-current/20") : "bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {NOTICE_TAGS[t]}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y rounded-xl border">
              <ToggleRow
                icon={Siren}
                title="Urgent"
                hint="Shown in red, reaches people even if they muted notices, and follows the urgent SMS setting."
                checked={urgent}
                onChange={setUrgent}
              />
              <ToggleRow
                icon={BellRing}
                title="Ask them to acknowledge"
                hint={'They tap "I have read this", and you can see who hasn\'t yet.'}
                checked={needsAck}
                onChange={setNeedsAck}
              />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <div className="text-[13px] font-medium">
                  Attachments <span className="font-normal text-muted-foreground">· PDF, photo or Word, up to 10 MB each</span>
                </div>
                <input ref={fileInput} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => void addFiles(e.target.files)} />
                <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={files.length + uploading >= MAX_FILES}>
                  {uploading ? <Loader2 className="animate-spin" /> : <Paperclip />} Attach
                </Button>
              </div>
              {errors.attachments && <p className="mb-2 text-xs text-danger">{errors.attachments}</p>}
              {files.length === 0 && !uploading ? (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="w-full rounded-xl border border-dashed px-4 py-5 text-center text-sm text-muted-foreground transition hover:border-foreground/30 hover:text-foreground"
                >
                  A date sheet, a circular, a photo: add up to {MAX_FILES} files
                </button>
              ) : (
                <ul className="space-y-2">
                  {files.map((f, i) => (
                    <li key={f.fileId ?? f.key} className="flex items-center gap-3 rounded-xl border px-3 py-2">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        {f.contentType.startsWith("image/") ? <ImageIcon className="size-4" /> : <FileText className="size-4" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{f.name}</span>
                        <span className="block text-xs text-muted-foreground">{fileSize(f.size)}</span>
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${f.name}`}
                        onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}
                      >
                        <X />
                      </Button>
                    </li>
                  ))}
                  {uploading > 0 && (
                    <li className="flex items-center gap-3 rounded-xl border border-dashed px-3 py-2.5 text-sm text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" /> Uploading {uploading === 1 ? "a file" : `${uploading} files`}…
                    </li>
                  )}
                </ul>
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-4 lg:sticky lg:top-20">
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <div className="text-[13px] font-medium text-muted-foreground">Reaches</div>
              {counting && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Counting" />}
            </div>
            {!audience.to.length ? (
              <p className="mt-2 text-sm text-muted-foreground">Pick who it&apos;s for to see how many people get it.</p>
            ) : nothingPicked ? (
              <p className="mt-2 text-sm text-muted-foreground">Pick classes or sections to see how many people get it.</p>
            ) : preview?.error && preview.key === audienceKey ? (
              <p className="mt-2 text-sm text-danger">{preview.error}</p>
            ) : (
              <div className={cn("transition-opacity", counting && "opacity-50")}>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-4xl font-semibold tracking-tight tabular-nums">{total.toLocaleString("en-IN")}</span>
                  <span className="text-sm text-muted-foreground">{total === 1 ? "person" : "people"}</span>
                </div>
                {reach && <p className="mt-1 text-sm font-medium">{reach.label}</p>}
                {reach && (
                  <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                    {(["parents", "students", "staff"] as const).map((k) => (
                      <div key={k} className={cn("rounded-lg bg-muted/50 px-2 py-2", !audience.to.includes(k) && "opacity-40")}>
                        <dt className="text-[11px] text-muted-foreground capitalize">{k}</dt>
                        <dd className="text-sm font-semibold tabular-nums">{reach[k].toLocaleString("en-IN")}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {reach && reach.withoutApp > 0 && (
                  <div className="mt-3 flex gap-2 rounded-lg bg-warning-soft/60 px-3 py-2 text-xs">
                    <Smartphone className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      <b className="tabular-nums">{reach.withoutApp.toLocaleString("en-IN")}</b> {reach.withoutApp === 1 ? "has" : "have"} no app yet.{" "}
                      {rules
                        ? rules.sms === "never" && rules.whatsapp === "never"
                          ? "They'll see it when they install the app."
                          : `They get an ${rules.sms !== "never" ? "SMS" : "WhatsApp message"} pointing to it.`
                        : "They'll see it when they install the app, or by SMS if the school sends one."}
                    </span>
                  </div>
                )}
                {rules && (
                  <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
                    <MessageSquareText className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      {urgent ? "Urgent notices" : "Notices"} also go by SMS: {CHANNEL_RULE_LABEL[rules.sms].toLowerCase()}
                      {settings?.available.whatsapp ? `; by WhatsApp: ${CHANNEL_RULE_LABEL[rules.whatsapp].toLowerCase()}` : ""}.{" "}
                      <Link href="/notices/settings" className="font-medium text-primary-ink hover:underline">
                        Channels
                      </Link>
                    </span>
                  </p>
                )}
              </div>
            )}
          </Card>

          <Card className="space-y-4 p-5">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-label="When">
              {(
                [
                  { v: "now", label: "Send now", Icon: Send },
                  { v: "later", label: "Schedule", Icon: CalendarClock },
                ] as const
              ).map((o) => (
                <button
                  key={o.v}
                  type="button"
                  role="radio"
                  aria-checked={when === o.v}
                  onClick={() => setWhen(o.v)}
                  className={cn(
                    "inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-sm font-medium transition [&_svg]:size-3.5",
                    when === o.v ? "bg-card shadow-soft" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <o.Icon /> {o.label}
                </button>
              ))}
            </div>
            {when === "later" && (
              <Field label="Goes out on" error={errors.sendAt} hint="India time. Up to 60 days ahead.">
                <Input type="datetime-local" value={sendAt} onChange={(e) => setSendAt(e.target.value)} min={minAt} />
              </Field>
            )}
            <div className="grid gap-2">
              <Button size="lg" disabled={disabled || (!counting && Boolean(reach) && total === 0)} onClick={() => validate() && setConfirming(true)}>
                {when === "later" ? <CalendarClock /> : <Send />}
                {when === "later"
                  ? "Schedule"
                  : reach && !counting
                    ? `Send to ${total.toLocaleString("en-IN")} ${total === 1 ? "person" : "people"}`
                    : "Send now"}
              </Button>
              {existing?.status !== "scheduled" && (
                <Button variant="outline" disabled={disabled} onClick={saveDraft}>
                  {busy === "draft" ? <Loader2 className="animate-spin" /> : <Save />} Save as a draft
                </Button>
              )}
              {existing?.status === "scheduled" && (
                <Button variant="outline" disabled={disabled} onClick={saveDraft}>
                  {busy === "draft" ? <Loader2 className="animate-spin" /> : <Save />} Save changes
                </Button>
              )}
            </div>
            {!counting && reach && total === 0 && (
              <p className="text-xs text-muted-foreground">No one is in this audience yet, so there&apos;s no one to send it to.</p>
            )}
          </Card>

          <PhonePreview
            who={audience.to.includes("parents") ? "a parent's" : audience.to.includes("students") ? "a student's" : "a staff member's"}
            title={title}
            body={body}
            tag={tag}
            urgent={urgent}
            needsAck={needsAck}
            files={files}
          />
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="default"
        title={when === "later" ? "Schedule this notice?" : `Send to ${total.toLocaleString("en-IN")} ${total === 1 ? "person" : "people"}?`}
        description={
          when === "later" ? (
            <>
              It goes out on <b>{formatDateTime(fromLocalInput(sendAt))}</b> to {reach?.label ?? "the people picked"}. You can change or cancel it until then.
            </>
          ) : (
            <>
              <b>{reach?.label}</b> get it in the app right away{urgent ? ", marked urgent" : ""}. A sent notice can&apos;t be changed or taken back.
            </>
          )
        }
        confirmLabel={when === "later" ? "Schedule" : "Send now"}
        onConfirm={send}
      />
    </div>
  );
}

function SectionTitle({ n, title }: { n: number; title: string }) {
  return (
    <div className="mb-4 flex items-center gap-2.5">
      <span className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary-ink">{n}</span>
      <h2 className="font-semibold">{title}</h2>
    </div>
  );
}

function ToggleRow({
  icon: Icon,
  title,
  hint,
  checked,
  onChange,
}: {
  icon: typeof Siren;
  title: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const id = React.useId();
  return (
    <div className="flex items-start gap-3 p-3.5">
      <Icon className={cn("mt-0.5 size-4 shrink-0", checked ? "text-primary-ink" : "text-muted-foreground")} />
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

/** How it looks on a parent's phone: the push, then the notice opened. */
function PhonePreview({
  who,
  title,
  body,
  tag,
  urgent,
  needsAck,
  files,
}: {
  who: string;
  title: string;
  body: string;
  tag: NoticeTag;
  urgent: boolean;
  needsAck: boolean;
  files: Attachment[];
}) {
  const { me } = useSession();
  const school = me?.school.name ?? "School";
  const t = title.trim() || "Your notice's title";
  return (
    <Card className="overflow-hidden p-0">
      <div className="border-b px-5 py-3 text-[13px] font-medium text-muted-foreground">On {who} phone</div>
      <div className="bg-gradient-to-b from-muted/60 to-muted/20 px-5 py-5">
        <div className="mx-auto w-full max-w-[280px] rounded-[2rem] border-[6px] border-foreground/85 bg-background p-3 shadow-xl">
          <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-foreground/15" />
          <div className="mb-3 rounded-2xl bg-muted/70 p-2.5 text-[11px] shadow-sm">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="font-medium">{school}</span>
              <span>now</span>
            </div>
            <div className={cn("mt-0.5 truncate font-semibold", urgent && "text-danger")}>{urgent ? `Urgent: ${t}` : t}</div>
            <div className="line-clamp-2 text-muted-foreground">{body.trim() || "The first lines of the notice show here."}</div>
          </div>
          <div className={cn("rounded-2xl border p-3", urgent && "border-danger/40")}>
            <div className="flex flex-wrap items-center gap-1">
              <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-medium", TAG_TONE[tag])}>{NOTICE_TAGS[tag]}</span>
              {urgent && <span className="rounded-full bg-danger-soft px-1.5 py-0.5 text-[10px] font-medium text-danger">Urgent</span>}
            </div>
            <div className="mt-1.5 text-[13px] font-semibold leading-snug">{t}</div>
            <p className="mt-1 max-h-40 overflow-hidden whitespace-pre-wrap text-[11px] leading-relaxed text-muted-foreground">
              {body.trim() || "Write the notice and it shows here as parents will read it."}
            </p>
            {files.length > 0 && (
              <div className="mt-2 space-y-1">
                {files.slice(0, 3).map((f) => (
                  <div key={f.fileId ?? f.key} className="flex items-center gap-1.5 rounded-lg bg-muted px-2 py-1 text-[10px]">
                    <Paperclip className="size-3 shrink-0" /> <span className="truncate">{f.name}</span>
                  </div>
                ))}
              </div>
            )}
            {needsAck && (
              <div className="mt-2.5 rounded-lg bg-primary py-1.5 text-center text-[11px] font-medium text-primary-foreground">I have read this</div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
