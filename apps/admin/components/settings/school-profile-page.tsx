"use client";
import * as React from "react";
import Link from "next/link";
import { CalendarRange, ExternalLink, ImageUp, Lock, Trash2 } from "lucide-react";
import {
  BOARDS,
  Hex,
  LOGO_MAX_BYTES,
  LOGO_TYPES,
  SchoolContact,
  UpdateSchoolProfile,
  letterheadContact,
  type SchoolProfile,
  type UploadTicket,
} from "@erp/contracts";
import { Button, Card, ColorChoice, Field, Input, PageHeader, Select, Skeleton, brandStyle, toast } from "@erp/ui";
import { SchoolMark } from "@erp/ui/shell";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";

export function SchoolProfilePage() {
  return (
    <RequirePermission permission="settings.manage">
      <Profile />
    </RequirePermission>
  );
}

type Form = { phone: string; email: string; website: string; line1: string; city: string; state: string; pincode: string; board: string; color: string };

const formOf = (p: SchoolProfile): Form => ({
  phone: p.contact?.phone ?? "",
  email: p.contact?.email ?? "",
  website: p.contact?.website ?? "",
  line1: p.address?.line1 ?? "",
  city: p.address?.city ?? "",
  state: p.address?.state ?? "",
  pincode: p.address?.pincode ?? "",
  board: p.board ?? "",
  color: p.color ?? "#4338ca",
});

const bodyOf = (f: Form) => ({
  board: f.board || null,
  address: { line1: f.line1.trim() || undefined, city: f.city.trim() || undefined, state: f.state.trim() || undefined, pincode: f.pincode || undefined },
  contact: { phone: f.phone.trim(), email: f.email.trim(), website: f.website.trim() },
  color: f.color,
});

function Profile() {
  const session = useSession();
  const { data, error, reload, setData } = useApi<SchoolProfile>("/school/profile");
  const [form, setForm] = React.useState<Form | null>(null);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);

  // the saved profile fills the form once it arrives
  const [loaded, setLoaded] = React.useState<SchoolProfile | null>(null);
  if (data && data !== loaded) {
    setLoaded(data);
    if (!loaded) setForm(formOf(data));
  }

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data || !form) return <ProfileSkeleton />;

  const dirty = JSON.stringify(form) !== JSON.stringify(formOf(data));
  const set = (k: keyof Form) => (v: string) => {
    setForm((f) => (f ? { ...f, [k]: v } : f));
    setErrors((e) => {
      const next = { ...e };
      for (const key of Object.keys(next)) if (key.endsWith(k)) delete next[key];
      return next;
    });
  };
  const err = (k: keyof Form) => errors[k] ?? errors[`contact.${k}`] ?? errors[`address.${k}`];

  const fresh = async (p: SchoolProfile) => {
    setData(p);
    setLoaded(p);
    setForm(formOf(p));
    // the panel's colour and logo follow
    await session.reload();
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = bodyOf(form);
    const v = check(UpdateSchoolProfile, body);
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setBusy(true);
    try {
      await fresh(await api.put<SchoolProfile>("/school/profile", body));
      toast.success("School profile saved", { description: "Certificates, report cards and receipts use it from now on." });
    } catch (x) {
      const fields = apiFieldErrors(x);
      if (fields) setErrors(fields);
      else toast.error(errorMessage(x));
    } finally {
      setBusy(false);
    }
  };

  // the letterhead as it prints, with what is typed so far
  const typedContact = SchoolContact.safeParse(bodyOf(form).contact);
  const preview = {
    name: data.name,
    address: [form.line1, form.city, [form.state, form.pincode].filter(Boolean).join(" ")]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(", "),
    board: form.board,
    contact: letterheadContact(typedContact.success ? typedContact.data : data.contact),
    color: Hex.safeParse(form.color).success ? form.color : (data.color ?? "#4338ca"),
    logoUrl: data.logoUrl,
  };

  return (
    <div className="pb-10">
      <PageHeader
        eyebrow="Settings"
        title="School profile"
        description="How the school appears on certificates, report cards, fee receipts, the admin panel and the app."
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <form onSubmit={save} noValidate>
            <Card className="p-6">
              <h2 className="text-base font-semibold">Contact and address</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">Printed under the school&apos;s name on every letterhead.</p>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <Field label="Office phone" error={err("phone")} hint="A mobile, or a landline with its STD code.">
                  <Input value={form.phone} onChange={(e) => set("phone")(e.target.value)} inputMode="tel" placeholder="0141 2345678" />
                </Field>
                <Field label="Email" error={err("email")}>
                  <Input value={form.email} onChange={(e) => set("email")(e.target.value)} type="email" placeholder="office@yourschool.in" />
                </Field>
                <Field label="Website" error={err("website")} className="sm:col-span-2">
                  <Input value={form.website} onChange={(e) => set("website")(e.target.value)} placeholder="www.yourschool.in" />
                </Field>
                <Field label="Street and area" error={err("line1")} className="sm:col-span-2">
                  <Input value={form.line1} onChange={(e) => set("line1")(e.target.value)} placeholder="12 Civil Lines" />
                </Field>
                <Field label="City" error={err("city")}>
                  <Input value={form.city} onChange={(e) => set("city")(e.target.value)} />
                </Field>
                <Field label="State" error={err("state")}>
                  <Input value={form.state} onChange={(e) => set("state")(e.target.value)} />
                </Field>
                <Field label="PIN code" error={err("pincode")}>
                  <Input value={form.pincode} onChange={(e) => set("pincode")(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" />
                </Field>
                <Field label="Board" error={err("board")} hint="Printed as “Affiliated to …”.">
                  <Select value={form.board} onChange={(e) => set("board")(e.target.value)}>
                    <option value="">Not shown</option>
                    {BOARDS.map((b) => (
                      <option key={b}>{b}</option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div className="mt-6 border-t pt-5">
                <h2 className="text-base font-semibold">School colour</h2>
                <p className="mt-0.5 text-sm text-muted-foreground">Used across the admin panel, the app, letterheads and receipts.</p>
                <div className="mt-3">
                  <ColorChoice value={form.color} onChange={set("color")} />
                </div>
                {err("color") && <p className="mt-2 text-sm text-danger">{err("color")}</p>}
              </div>

              <div className="mt-6 flex justify-end gap-2 border-t pt-5">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={!dirty || busy}
                  onClick={() => {
                    setForm(formOf(data));
                    setErrors({});
                  }}
                >
                  Undo changes
                </Button>
                <Button type="submit" loading={busy} disabled={!dirty}>
                  Save
                </Button>
              </div>
            </Card>
          </form>

          <LogoCard profile={data} color={preview.color} onChanged={fresh} />
        </div>

        <div className="space-y-6">
          <Card className="p-6">
            <h2 className="text-base font-semibold">How the letterhead looks</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">On certificates, report cards and fee receipts, as you type.</p>
            <Letterhead {...preview} />
          </Card>

          <Card className="p-6">
            <div className="flex items-center gap-2">
              <Lock className="size-4 text-muted-foreground" />
              <h2 className="text-base font-semibold">Kept by the platform team</h2>
            </div>
            <dl className="mt-3 divide-y text-sm">
              <Row label="School name">{data.name}</Row>
              <Row label="School code" hint="Families type it in the common app">
                <span className="font-mono">{data.code}</span>
              </Row>
              <Row label="Admin panel">
                <a href={data.adminUrl} className="inline-flex items-center gap-1 text-primary-ink hover:underline" target="_blank" rel="noreferrer">
                  {data.adminUrl.replace(/^https?:\/\//, "")} <ExternalLink className="size-3" />
                </a>
              </Row>
              {data.appName && <Row label="School app">{data.appName}</Row>}
              <Row label="Plan">{data.plan ?? "None"}</Row>
              <Row label="Time zone">{data.timezone}</Row>
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">To change these, write to the platform team.</p>
          </Card>

          <Card className="p-6">
            <div className="flex items-center gap-2">
              <CalendarRange className="size-4 text-muted-foreground" />
              <h2 className="text-base font-semibold">Academic year</h2>
            </div>
            {data.currentYear ? (
              <p className="mt-2 text-sm">
                <span className="font-semibold">{data.currentYear.name}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {formatDate(data.currentYear.startsOn)} to {formatDate(data.currentYear.endsOn)}
                </span>
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No current year yet.</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link href="/classes">Classes and class teachers</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/rollover">Year-end promotion</Link>
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="text-muted-foreground">
        {label}
        {hint && <div className="text-[11px] leading-tight">{hint}</div>}
      </dt>
      <dd className="min-w-0 truncate text-right font-medium">{children}</dd>
    </div>
  );
}

/** A small likeness of the PDF letterhead (files/pdf-kit.ts): logo on the left, the name in the school's colour, grey lines, a rule. */
function Letterhead(p: { name: string; address: string; board: string; contact: string | null; color: string; logoUrl: string | null }) {
  return (
    <div className="mt-4 overflow-hidden rounded-xl border bg-white p-5 text-slate-900 shadow-soft" aria-label="Letterhead preview">
      <div className="relative min-h-14">
        <div className="absolute left-0 top-0" style={brandStyle(p.color)}>
          <SchoolMark name={p.name} logoUrl={p.logoUrl} className="size-12 rounded-lg" />
        </div>
        <div className="px-14 text-center">
          <div className="text-[15px] font-bold leading-tight" style={{ color: p.color }}>
            {p.name}
          </div>
          {p.address && <div className="mt-1 text-[11px] text-slate-500">{p.address}</div>}
          {p.board && <div className="text-[11px] text-slate-500">Affiliated to {p.board}</div>}
          {p.contact && <div className="text-[11px] text-slate-500">{p.contact}</div>}
        </div>
      </div>
      <div className="mt-3 h-[1.5px] w-full" style={{ backgroundColor: p.color }} />
      <div className="mt-4 space-y-2" aria-hidden>
        <div className="mx-auto h-2.5 w-1/3 rounded bg-slate-200" />
        <div className="h-2 w-full rounded bg-slate-100" />
        <div className="h-2 w-5/6 rounded bg-slate-100" />
      </div>
    </div>
  );
}

function LogoCard({ profile, color, onChanged }: { profile: SchoolProfile; color: string; onChanged: (p: SchoolProfile) => Promise<void> }) {
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState<"upload" | "remove" | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const upload = async (file: File) => {
    setError(null);
    if (!(LOGO_TYPES as readonly string[]).includes(file.type)) return setError("Use a PNG, JPG or WebP image.");
    if (file.size > LOGO_MAX_BYTES) return setError("The logo must be 2 MB or smaller.");
    setBusy("upload");
    try {
      const meta = { contentType: file.type, size: file.size, name: file.name };
      const ticket = await api.post<UploadTicket>("/school/logo/upload", meta);
      const put = await fetch(ticket.url, { method: "PUT", headers: ticket.headers, body: file });
      if (!put.ok) throw new Error("upload");
      await onChanged(await api.put<SchoolProfile>("/school/logo", { ...meta, key: ticket.key }));
      toast.success("Logo updated");
    } catch (e) {
      setError(e instanceof Error && e.message === "upload" ? "The upload didn't finish. Check the connection and try again." : errorMessage(e));
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  };

  const remove = async () => {
    setBusy("remove");
    try {
      await onChanged(await api.delete<SchoolProfile>("/school/logo"));
      toast.success("Logo removed");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="p-6">
      <h2 className="text-base font-semibold">Logo</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Square works best, at least 256 pixels. PNG, JPG or WebP, up to 2 MB. Letterheads print PNG and JPG logos.
      </p>
      <div
        className="mt-4 flex items-center gap-4 rounded-xl border border-dashed p-4"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const file = e.dataTransfer.files[0];
          if (file) void upload(file);
        }}
      >
        <div style={brandStyle(color)}>
          <SchoolMark name={profile.name} logoUrl={profile.logoUrl} className="size-20 rounded-2xl text-2xl" />
        </div>
        <div className="min-w-0 text-sm text-muted-foreground">
          {profile.logoUrl
            ? "On the sign-in page, the panel, the app and every letterhead. Drop a new image here to replace it."
            : "No logo yet: the school's initials show on its colour. Drop an image here, or choose one."}
          {profile.appName && <div className="mt-1 text-xs">The school&apos;s own app shows a new logo after its next update.</div>}
        </div>
      </div>
      {error && (
        <Note tone="danger" className="mt-3">
          {error}
        </Note>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <input
          ref={input}
          type="file"
          accept={LOGO_TYPES.join(",")}
          className="hidden"
          aria-label="Logo image"
          onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])}
        />
        <Button variant="outline" onClick={() => input.current?.click()} loading={busy === "upload"}>
          <ImageUp /> {profile.logoUrl ? "Replace logo" : "Upload logo"}
        </Button>
        {profile.logoUrl && (
          <Button variant="ghost" onClick={() => void remove()} loading={busy === "remove"}>
            <Trash2 /> Remove
          </Button>
        )}
      </div>
    </Card>
  );
}

function ProfileSkeleton() {
  return (
    <div className="pb-10" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="mt-2 h-4 w-96 max-w-full" />
      <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <Skeleton className="h-[520px]" />
        <Skeleton className="h-80" />
      </div>
    </div>
  );
}
