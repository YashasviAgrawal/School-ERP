"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ImagePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Input, Select } from "@/components/ui/input";
import { removeLogoAction, updateSchoolSettingsAction, uploadLogoAction } from "@/server/core/platform/school-actions";
import { cn, initials, readableOn } from "@/lib/utils";

export function LogoUploader({ logoUrl, name, color }: { logoUrl: string | null; name: string; color: string }) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [pending, start] = React.useTransition();
  const upload = (file: File) =>
    start(async () => {
      const fd = new FormData();
      fd.set("logo", file);
      const res = await uploadLogoAction(fd);
      if (!res.ok) toast.error(res.error.message);
      else toast.success("Logo updated");
      router.refresh();
    });
  return (
    <div className="flex items-center gap-5">
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt="School logo" className="size-20 rounded-2xl border bg-white object-contain p-2" />
      ) : (
        <span className="flex size-20 items-center justify-center rounded-2xl text-2xl font-semibold" style={{ background: color, color: readableOn(color) }}>
          {initials(name)}
        </span>
      )}
      <div className="space-y-2">
        <div className="flex gap-2">
          <Button variant="outline" size="sm" loading={pending} onClick={() => input.current?.click()}>
            <ImagePlus /> {logoUrl ? "Replace logo" : "Upload logo"}
          </Button>
          {logoUrl && (
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  await removeLogoAction();
                  router.refresh();
                })
              }
            >
              <Trash2 /> Remove
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Square PNG, JPG or WebP, under 2 MB. Shown on login screens, report cards and the parent app.</p>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          aria-label="Logo file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}

type Settings = {
  "attendance.teacherCanEditUntil": "end_of_day" | "never";
  "attendance.defaulterBelow": number;
  "calendar.weeklyOff": "sun" | "sun_2_4_sat" | "sun_sat";
  "marks.testResultsPublishedBy": "teacher" | "admin";
  "marks.verifyStep": boolean;
  "marks.reportCardTemplate": "cbse" | "icse" | "state" | "simple";
  "privacy.hideGuardianContactsFromTeachers": boolean;
  "requests.reminderAfterHours": number;
  "diary.digestTime": string;
  "diary.seenAcknowledgement": boolean;
  "family.leaverAccessDays": number;
  "auth.studentLogin": boolean;
  "auth.studentLoginFrom": "all" | "middle" | "secondary" | "senior_secondary";
  "announcements.smsForUrgent": boolean;
  "rollover.rollNumberRule": "alphabetical" | "previous";
};

/** `when`: shown only while that switch is on */
type Row =
  | { key: keyof Settings; kind: "switch"; label: string; hint: string; module?: string; when?: keyof Settings }
  | { key: keyof Settings; kind: "select"; label: string; hint: string; options: [string, string][]; module?: string; when?: keyof Settings }
  | { key: keyof Settings; kind: "number" | "time"; label: string; hint: string; suffix?: string; module?: string; when?: keyof Settings };

const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "Calendar & attendance",
    rows: [
      { key: "calendar.weeklyOff", kind: "select", label: "Weekly off", hint: "School is closed on these days every week. Holidays are added in the calendar.", options: [["sun", "Sundays"], ["sun_2_4_sat", "Sundays, 2nd & 4th Saturdays"], ["sun_sat", "Saturdays & Sundays"]] },
      { key: "attendance.defaulterBelow", kind: "number", module: "attendance", label: "Flag students whose attendance is below", hint: "They appear in the defaulters list.", suffix: "%" },
      { key: "attendance.teacherCanEditUntil", kind: "select", module: "attendance", label: "Teachers can correct attendance", hint: "After this, only people allowed to edit past days can change it.", options: [["end_of_day", "Until the end of the day"], ["never", "Never — ask the office"]] },
    ],
  },
  {
    title: "Tests, marks & report cards",
    rows: [
      { key: "marks.testResultsPublishedBy", kind: "select", module: "tests", label: "Class test results go to parents", hint: "Who sends a class test's marks to parents.", options: [["teacher", "When the teacher publishes"], ["admin", "When the school publishes"]] },
      { key: "marks.verifyStep", kind: "switch", module: "marks", label: "Verify marks before publishing", hint: "Class teacher (or exam coordinator) checks marks before they reach parents." },
      { key: "marks.reportCardTemplate", kind: "select", module: "marks", label: "Report card layout", hint: "Board-style template used for term report cards.", options: [["cbse", "CBSE"], ["icse", "ICSE"], ["state", "State board"], ["simple", "Simple"]] },
    ],
  },
  {
    title: "Diary & notices",
    rows: [
      { key: "diary.digestTime", kind: "time", module: "diary", label: "Daily diary digest", hint: "Parents get one summary of the day's homework at this time." },
      { key: "diary.seenAcknowledgement", kind: "switch", module: "diary", label: "Ask parents to mark homework as seen", hint: "Teachers see who has read each diary entry." },
      { key: "announcements.smsForUrgent", kind: "switch", module: "announcements", label: "Also send urgent notices by SMS", hint: "SMS costs apply. Normal notices stay in the app." },
    ],
  },
  {
    title: "Parents & privacy",
    rows: [
      { key: "privacy.hideGuardianContactsFromTeachers", kind: "switch", label: "Hide parent phone numbers from teachers", hint: "Teachers contact parents through the app instead." },
      { key: "requests.reminderAfterHours", kind: "number", module: "requests", label: "Remind staff about pending requests after", hint: "A gentle nudge if a parent request is still open.", suffix: "hours" },
      { key: "family.leaverAccessDays", kind: "number", label: "Parents of students who leave keep access for", hint: "They can still download report cards and certificates.", suffix: "days" },
      { key: "auth.studentLogin", kind: "switch", label: "Allow student login", hint: "Students sign in with their admission number and a password a parent sets. They see their own homework, timetable and marks, and can't change anything." },
      { key: "auth.studentLoginFrom", kind: "select", label: "Student login is for", hint: "Younger students use their parents' app.", when: "auth.studentLogin", options: [["middle", "Class 6 and up"], ["secondary", "Class 9 and up"], ["senior_secondary", "Class 11 and up"], ["all", "Every class"]] },
    ],
  },
  {
    title: "Year-end",
    rows: [
      { key: "rollover.rollNumberRule", kind: "select", label: "Roll numbers in the new year", hint: "Used by the year-end rollover.", options: [["alphabetical", "Re-number alphabetically"], ["previous", "Keep last year's order"]] },
    ],
  },
];

export function SettingsForm({ initial, modules }: { initial: Settings; modules: string[] }) {
  const router = useRouter();
  const [v, setV] = React.useState(initial);
  const [saved, setSaved] = React.useState(initial);
  const [pending, start] = React.useTransition();
  const changed = (Object.keys(v) as (keyof Settings)[]).filter((k) => v[k] !== saved[k]);
  const on = new Set(modules);
  const set = <K extends keyof Settings>(k: K, value: Settings[K]) => setV((x) => ({ ...x, [k]: value }));

  return (
    <div className="space-y-6">
      {GROUPS.map((g) => {
        const rows = g.rows.filter((r) => (!r.module || on.has(r.module)) && (!r.when || v[r.when] === true));
        if (!rows.length) return null;
        return (
          <section key={g.title}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{g.title}</h3>
            <ul className="divide-y rounded-xl border">
              {rows.map((r) => (
                <li key={r.key} className={cn("flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center", v[r.key] !== saved[r.key] && "bg-warning-soft/40")}>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{r.label}</p>
                    <p className="text-xs text-muted-foreground">{r.hint}</p>
                  </div>
                  <div className="shrink-0">
                    {r.kind === "switch" && <Switch checked={v[r.key] as boolean} onCheckedChange={(x) => set(r.key, x as never)} aria-label={r.label} />}
                    {r.kind === "select" && (
                      <Select value={String(v[r.key])} onChange={(e) => set(r.key, e.target.value as never)} className="w-full sm:w-60" aria-label={r.label}>
                        {r.options.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </Select>
                    )}
                    {r.kind === "time" && <Input type="time" value={String(v[r.key])} onChange={(e) => set(r.key, e.target.value as never)} className="w-32" aria-label={r.label} />}
                    {r.kind === "number" && (
                      <div className="flex items-center gap-2">
                        <Input type="number" value={String(v[r.key])} onChange={(e) => set(r.key, Number(e.target.value) as never)} className="w-24 text-right" aria-label={r.label} />
                        <span className="text-sm text-muted-foreground">{r.suffix}</span>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <div className="flex items-center justify-end gap-3">
        {changed.length > 0 && <span className="text-sm text-muted-foreground">{changed.length} unsaved</span>}
        <Button variant="ghost" disabled={!changed.length || pending} onClick={() => setV(saved)}>
          Discard
        </Button>
        <Button
          disabled={!changed.length}
          loading={pending}
          onClick={() =>
            start(async () => {
              const patch = Object.fromEntries(changed.map((k) => [k, v[k]]));
              const res = await updateSchoolSettingsAction(patch);
              if (!res.ok) return void toast.error(res.error.message);
              setSaved(v);
              toast.success("Settings saved");
              router.refresh();
            })
          }
        >
          Save settings
        </Button>
      </div>
    </div>
  );
}
