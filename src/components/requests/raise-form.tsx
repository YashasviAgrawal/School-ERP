"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Camera, Check, ChevronRight, CircleAlert, FileText, Paperclip, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { KIND_STYLE, KindIcon, fieldLabel } from "@/components/requests/styles";
import { raiseRequestAction } from "@/server/modules/requests/actions";
import { addDays, eachDay, fmtDate } from "@/lib/dates";
import { shrinkImage } from "@/lib/shrink-image";
import { cn, pluralize } from "@/lib/utils";

type Kind = keyof typeof KIND_STYLE;
type TypeChoice = { id: string; kind: Kind; name: string; description: string | null; route: "class_teacher" | "office" };

const LEAVE_REASONS = ["Fever / unwell", "Doctor's appointment", "Family function", "Out of town", "Religious occasion"];
const CERTIFICATES = [
  { v: "bonafide", label: "Bonafide" },
  { v: "character", label: "Character" },
  { v: "tc", label: "Transfer (TC)" },
  { v: "other", label: "Other" },
];
const PURPOSES = ["Passport", "Bank account", "Scholarship", "Sports trial", "Visa"];
const MEETING_TIMES = ["Before school", "During school hours", "After school"];
const FIELDS = ["firstName", "lastName", "dateOfBirth", "gender", "bloodGroup", "addressLine", "city", "state", "pincode"] as const;

export function RaiseForm({
  studentId,
  childName,
  types,
  today,
  presetTypeId,
  profile,
  classTeacher,
}: {
  studentId: string;
  childName: string;
  types: TypeChoice[];
  today: string;
  presetTypeId?: string;
  profile: Record<string, string | null>;
  classTeacher: string | null;
}) {
  const router = useRouter();
  const [typeId, setTypeId] = React.useState<string | null>(types.find((t) => t.id === presetTypeId)?.id ?? null);
  const type = types.find((t) => t.id === typeId) ?? null;

  // leave
  const [days, setDays] = React.useState<"today" | "tomorrow" | "pick">("today");
  const [from, setFrom] = React.useState(today);
  const [to, setTo] = React.useState(today);
  const [reason, setReason] = React.useState("");
  // correction
  const [fields, setFields] = React.useState<string[]>([]);
  const [values, setValues] = React.useState<Record<string, string>>({});
  // certificate
  const [certificate, setCertificate] = React.useState("bonafide");
  const [purpose, setPurpose] = React.useState("");
  // meeting
  const [topic, setTopic] = React.useState("");
  const [meetDay, setMeetDay] = React.useState<string | null>(null);
  const [meetTime, setMeetTime] = React.useState<string | null>(null);
  // query
  const [message, setMessage] = React.useState("");

  const [file, setFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const photoRef = React.useRef<HTMLInputElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const pickDays = (d: "today" | "tomorrow" | "pick") => {
    setDays(d);
    const day = d === "today" ? today : d === "tomorrow" ? addDays(today, 1) : null;
    if (day) {
      setFrom(day);
      setTo(day);
    }
  };

  const addFile = async (list: FileList | null) => {
    const f = list?.[0];
    if (!f) return;
    if (!/^image\/|^application\/pdf$/.test(f.type)) return toast.error(`“${f.name}” isn't a photo or PDF.`);
    const small = await shrinkImage(f);
    if (small.size > 10 * 1024 * 1024) return toast.error(`“${f.name}” is larger than 10 MB.`);
    setFile(small);
  };

  const leaveDays = from && to && to >= from ? eachDay(from, to).length : 0;
  const ready = !type
    ? false
    : type.kind === "leave"
      ? leaveDays > 0 && reason.trim().length >= 3
      : type.kind === "profile_correction"
        ? fields.length > 0 && fields.every((f) => (values[f] ?? "").trim())
        : type.kind === "certificate"
          ? purpose.trim().length >= 3
          : type.kind === "meeting"
            ? topic.trim().length >= 3
            : message.trim().length >= 5;

  const submit = () =>
    start(async () => {
      if (!type) return;
      setError(null);
      const payload =
        type.kind === "leave"
          ? { typeId: type.id, fromDate: from, toDate: to, reason }
          : type.kind === "profile_correction"
            ? { typeId: type.id, changes: fields.map((f) => ({ field: f, to: values[f] ?? "" })), reason: reason || null }
            : type.kind === "certificate"
              ? { typeId: type.id, certificate, purpose }
              : type.kind === "meeting"
                ? { typeId: type.id, topic, fromDate: meetDay, preferredTime: meetTime }
                : { typeId: type.id, message };
      const form = new FormData();
      form.set("payload", JSON.stringify(payload));
      if (file) form.set("file", file);
      const res = await raiseRequestAction(studentId, form);
      if (!res.ok) return setError(res.error.message);
      toast.success("Request sent", { description: res.data.route === "office" ? "The school office will reply here." : `${classTeacher ?? "The class teacher"} will reply here.` });
      router.push(`/family/requests/${res.data.id}`);
      router.refresh();
    });

  const chip = (on: boolean) => cn("rounded-full border px-3.5 py-2 text-sm font-medium transition active:scale-95", on ? "border-primary bg-primary text-primary-foreground shadow-soft" : "bg-card");

  if (!type)
    return (
      <div className="space-y-2.5">
        {types.map((t) => (
          <button key={t.id} type="button" onClick={() => setTypeId(t.id)} className="flex w-full items-center gap-3 rounded-2xl border bg-card p-3.5 text-left shadow-soft transition active:scale-[0.99]">
            <KindIcon kind={t.kind} />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">{t.name}</span>
              {t.description && <span className="block text-[13px] leading-snug text-muted-foreground">{t.description}</span>}
            </span>
            <ChevronRight className="size-4 text-muted-foreground" />
          </button>
        ))}
      </div>
    );

  const goesTo = type.route === "office" || !classTeacher ? "the school office" : `${classTeacher} (class teacher)`;

  return (
    <div className="space-y-5 pb-28">
      <button type="button" onClick={() => (setTypeId(null), setError(null))} className="flex w-full items-center gap-3 rounded-2xl border bg-card p-3 text-left shadow-soft">
        <KindIcon kind={type.kind} className="size-9" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{type.name}</span>
          <span className="block text-xs text-muted-foreground">Goes to {goesTo}</span>
        </span>
        <span className="flex items-center gap-1 text-xs font-medium text-primary">
          <ArrowLeft className="size-3.5" /> Change
        </span>
      </button>

      {type.kind === "leave" && (
        <>
          <Block title={`Which days will ${childName} be away?`}>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["today", `Today, ${fmtDate(today, "short")}`],
                  ["tomorrow", `Tomorrow, ${fmtDate(addDays(today, 1), "short")}`],
                  ["pick", "More days"],
                ] as const
              ).map(([v, label]) => (
                <button key={v} type="button" onClick={() => pickDays(v)} className={chip(days === v)} aria-pressed={days === v}>
                  {label}
                </button>
              ))}
            </div>
            {days === "pick" && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <label className="text-xs font-medium text-muted-foreground">
                  From
                  <Input type="date" value={from} min={addDays(today, -7)} max={addDays(today, 90)} onChange={(e) => (setFrom(e.target.value), to < e.target.value && setTo(e.target.value))} className="mt-1" />
                </label>
                <label className="text-xs font-medium text-muted-foreground">
                  To
                  <Input type="date" value={to} min={from} max={addDays(today, 90)} onChange={(e) => setTo(e.target.value)} className="mt-1" />
                </label>
              </div>
            )}
            {leaveDays > 0 && (
              <p className="mt-2 text-sm text-muted-foreground">
                {from === to ? fmtDate(from, "weekday") : `${fmtDate(from, "short")} to ${fmtDate(to, "short")}`} · <b className="text-foreground">{pluralize(leaveDays, "day")}</b>
              </p>
            )}
          </Block>
          <Block title="Why?">
            <div className="flex flex-wrap gap-2">
              {LEAVE_REASONS.map((r) => (
                <button key={r} type="button" onClick={() => setReason(r)} className={chip(reason === r)} aria-pressed={reason === r}>
                  {r}
                </button>
              ))}
            </div>
            <Textarea value={LEAVE_REASONS.includes(reason) ? "" : reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="Or write a reason" className="mt-3" />
          </Block>
        </>
      )}

      {type.kind === "profile_correction" && (
        <>
          <Block title="What needs correcting?" hint="Tap each detail that's wrong in the school's records.">
            <div className="flex flex-wrap gap-2">
              {FIELDS.map((f) => (
                <button key={f} type="button" onClick={() => setFields((l) => (l.includes(f) ? l.filter((x) => x !== f) : [...l, f]))} className={chip(fields.includes(f))} aria-pressed={fields.includes(f)}>
                  {fieldLabel(f)}
                </button>
              ))}
            </div>
          </Block>
          {fields.length > 0 && (
            <Block title="The right details">
              <div className="space-y-3">
                {fields.map((f) => (
                  <div key={f} className="rounded-xl border p-3">
                    <p className="text-xs font-medium text-muted-foreground">{fieldLabel(f)}</p>
                    <p className="mb-2 text-sm">
                      Now: <span className="text-muted-foreground">{profile[f] ? (f === "dateOfBirth" ? fmtDate(profile[f]!, "medium") : profile[f]) : "Not set"}</span>
                    </p>
                    {f === "gender" ? (
                      <div className="flex gap-2">
                        {["Male", "Female", "Other"].map((g) => (
                          <button key={g} type="button" onClick={() => setValues((v) => ({ ...v, [f]: g }))} className={chip(values[f] === g)}>
                            {g}
                          </button>
                        ))}
                      </div>
                    ) : f === "bloodGroup" ? (
                      <div className="flex flex-wrap gap-1.5">
                        {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((g) => (
                          <button key={g} type="button" onClick={() => setValues((v) => ({ ...v, [f]: g }))} className={cn(chip(values[f] === g), "px-3 py-1.5")}>
                            {g}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <Input
                        type={f === "dateOfBirth" ? "date" : "text"}
                        inputMode={f === "pincode" ? "numeric" : undefined}
                        max={f === "dateOfBirth" ? today : undefined}
                        value={values[f] ?? ""}
                        onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
                        placeholder="Correct value"
                        aria-label={`Correct ${fieldLabel(f)}`}
                      />
                    )}
                  </div>
                ))}
              </div>
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="Anything the office should know (optional)" className="mt-3" />
            </Block>
          )}
        </>
      )}

      {type.kind === "certificate" && (
        <>
          <Block title="Which certificate?">
            <div className="flex flex-wrap gap-2">
              {CERTIFICATES.map((c) => (
                <button key={c.v} type="button" onClick={() => setCertificate(c.v)} className={chip(certificate === c.v)} aria-pressed={certificate === c.v}>
                  {c.label}
                </button>
              ))}
            </div>
          </Block>
          <Block title="What is it for?">
            <div className="flex flex-wrap gap-2">
              {PURPOSES.map((p) => (
                <button key={p} type="button" onClick={() => setPurpose(p)} className={chip(purpose === p)} aria-pressed={purpose === p}>
                  {p}
                </button>
              ))}
            </div>
            <Input value={PURPOSES.includes(purpose) ? "" : purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={300} placeholder="Or write the purpose" className="mt-3" />
          </Block>
        </>
      )}

      {type.kind === "meeting" && (
        <>
          <Block title="What would you like to talk about?">
            <Textarea value={topic} onChange={(e) => setTopic(e.target.value)} rows={3} maxLength={300} placeholder={`e.g. ${childName}'s progress in Maths`} />
          </Block>
          <Block title="When suits you?" hint="The teacher will confirm a time.">
            <div className="flex flex-wrap gap-2">
              {[
                { v: null, label: "Any day" },
                { v: addDays(today, 1), label: "Tomorrow" },
              ].map((d) => (
                <button key={d.label} type="button" onClick={() => setMeetDay(d.v)} className={chip(meetDay === d.v)}>
                  {d.label}
                </button>
              ))}
              <Input type="date" value={meetDay ?? ""} min={today} max={addDays(today, 60)} onChange={(e) => setMeetDay(e.target.value || null)} className="h-10 w-40" aria-label="Pick a day" />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {MEETING_TIMES.map((t) => (
                <button key={t} type="button" onClick={() => setMeetTime(meetTime === t ? null : t)} className={chip(meetTime === t)} aria-pressed={meetTime === t}>
                  {t}
                </button>
              ))}
            </div>
          </Block>
        </>
      )}

      {type.kind === "query" && (
        <Block title="Your question">
          <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={2000} placeholder="Write it the way you'd say it to the school." />
        </Block>
      )}

      <Block title={type.kind === "leave" ? "Doctor's note (optional)" : type.kind === "profile_correction" ? "Proof (helps the office)" : "Attachment (optional)"}>
        {file ? (
          <span className="flex items-center gap-2 rounded-xl border bg-card py-2 pl-3 pr-1.5 text-sm">
            <FileText className="size-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
            <button type="button" aria-label="Remove attachment" onClick={() => setFile(null)} className="flex size-7 items-center justify-center rounded-full hover:bg-muted">
              <X className="size-4" />
            </button>
          </span>
        ) : (
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => photoRef.current?.click()}>
              <Camera /> Photo
            </Button>
            <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
              <Paperclip /> PDF
            </Button>
          </div>
        )}
        <input ref={photoRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (void addFile(e.target.files), (e.target.value = ""))} />
        <input ref={fileRef} type="file" accept="application/pdf,image/*" hidden onChange={(e) => (void addFile(e.target.files), (e.target.value = ""))} />
        {type.kind === "profile_correction" && !file && <p className="mt-2 text-xs text-muted-foreground">A photo of the birth certificate or Aadhaar helps the office approve it quickly.</p>}
      </Block>

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-sm text-danger">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> {error}
        </p>
      )}

      <div className="fixed inset-x-0 z-30 border-t bg-background/95 px-4 py-3 backdrop-blur" style={{ bottom: "calc(env(safe-area-inset-bottom) + 64px)" }}>
        <div className="mx-auto max-w-lg">
          <Button className="h-12 w-full text-base" onClick={submit} loading={pending} disabled={!ready}>
            {ready ? <Send /> : <Check />} {type.kind === "leave" && leaveDays ? `Apply for ${pluralize(leaveDays, "day")} of leave` : "Send request"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Block({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <p className="text-[15px] font-semibold">{title}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <div className="mt-2.5">{children}</div>
    </section>
  );
}
