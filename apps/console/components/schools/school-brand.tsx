"use client";
import * as React from "react";
import { Download, ImageUp, Smartphone, Trash2 } from "lucide-react";
import {
  BOARDS,
  Hex,
  Hostname,
  LOGO_MAX_BYTES,
  LOGO_TYPES,
  MOBILE_APP_NAME_FITS,
  mobileAppKit,
  type PlatformSchoolDetail,
  type UploadTicket,
} from "@erp/contracts";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Field, Input, Select, brandStyle, toast } from "@erp/ui";
import { SchoolMark } from "@erp/ui/shell";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { ColorChoice, CopyButton, Detail, Note } from "../bits";

type Form = { name: string; board: string; city: string; state: string; pincode: string; color: string; appName: string; customDomain: string };

const formOf = (s: PlatformSchoolDetail): Form => ({
  name: s.name,
  board: s.board ?? "",
  city: s.address?.city ?? "",
  state: s.address?.state ?? "",
  pincode: s.address?.pincode ?? "",
  color: s.brand.color ?? "#4338ca",
  appName: s.brand.appName ?? "",
  customDomain: s.customDomain ?? "",
});

export function SchoolBrand({ school, onChanged }: { school: PlatformSchoolDetail; onChanged: (s: PlatformSchoolDetail) => void }) {
  const { is } = useSession();
  const canEdit = is("super_admin", "onboarding");
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <DetailsForm key={school.id} school={school} canEdit={canEdit} onChanged={onChanged} />
      <LogoCard school={school} canEdit={canEdit} onChanged={onChanged} />
      <MobileAppCard school={school} />
    </div>
  );
}

function DetailsForm({ school, canEdit, onChanged }: { school: PlatformSchoolDetail; canEdit: boolean; onChanged: (s: PlatformSchoolDetail) => void }) {
  const [f, setF] = React.useState<Form>(() => formOf(school));
  const [errors, setErrors] = React.useState<Partial<Record<keyof Form, string>>>({});
  const [busy, setBusy] = React.useState(false);
  const dirty = JSON.stringify(f) !== JSON.stringify(formOf(school));
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Partial<Record<keyof Form, string>> = {};
    if (f.name.trim().length < 3) errs.name = "Enter the school's name.";
    if (!Hex.safeParse(f.color).success) errs.color = "Use a colour like #4338ca.";
    if (f.pincode && !/^\d{6}$/.test(f.pincode)) errs.pincode = "Use the 6-digit PIN code.";
    if (f.customDomain && !Hostname.safeParse(f.customDomain).success) errs.customDomain = "Enter a domain like admin.yourschool.in, without https://.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const s = await api.patch<PlatformSchoolDetail>(`/platform/schools/${school.id}`, {
        name: f.name,
        board: f.board || null,
        address: { ...(school.address ?? {}), city: f.city || undefined, state: f.state || undefined, pincode: f.pincode || undefined },
        brand: { color: f.color, appName: f.appName },
        customDomain: f.customDomain.trim() || null,
      });
      onChanged(s);
      setF(formOf(s));
      toast.success("Saved");
    } catch (err) {
      const message = errorMessage(err);
      if (/domain/i.test(message)) setErrors({ customDomain: message });
      else toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="block">
        <CardTitle>Details and brand</CardTitle>
        <CardDescription className="mt-1">
          Changes show in the school&apos;s admin panel and app at once, and go into the school&apos;s audit log.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <form onSubmit={save} className="space-y-5">
          <fieldset disabled={!canEdit} className="grid gap-5 sm:grid-cols-2">
            <Field label="School name" error={errors.name} className="sm:col-span-2">
              <Input value={f.name} onChange={(e) => set("name", e.target.value)} />
            </Field>
            <Field label="Board">
              <Select value={f.board} onChange={(e) => set("board", e.target.value)}>
                <option value="">Not set</option>
                {BOARDS.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </Select>
            </Field>
            <Field label="City">
              <Input value={f.city} onChange={(e) => set("city", e.target.value)} />
            </Field>
            <Field label="State">
              <Input value={f.state} onChange={(e) => set("state", e.target.value)} />
            </Field>
            <Field label="PIN code" error={errors.pincode}>
              <Input value={f.pincode} onChange={(e) => set("pincode", e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" />
            </Field>
            <Field label="School colour" error={errors.color} className="sm:col-span-2">
              <ColorChoice value={f.color} onChange={(c) => set("color", c)} />
            </Field>
            <Field label="App name" hint="For the school's own app in the stores (see Mobile app below). Empty: it uses the common app.">
              <Input value={f.appName} onChange={(e) => set("appName", e.target.value)} maxLength={40} />
            </Field>
            <Field label="Custom domain" hint="Optional. Point it at the platform, then the admin panel opens there too." error={errors.customDomain}>
              <Input value={f.customDomain} onChange={(e) => set("customDomain", e.target.value.toLowerCase())} placeholder="admin.yourschool.in" />
            </Field>
          </fieldset>
          {canEdit ? (
            <div className="flex justify-end gap-2 border-t pt-4">
              <Button type="button" variant="ghost" disabled={!dirty || busy} onClick={() => setF(formOf(school))}>
                Undo changes
              </Button>
              <Button type="submit" loading={busy} disabled={!dirty}>
                Save
              </Button>
            </div>
          ) : (
            <Note>Support can look but not change a school. Ask onboarding or a super admin.</Note>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * The school's own app: what its brand file holds, the app kit to download,
 * and the steps that turn it into store builds. Those run in the code with
 * the EAS account (apps/mobile/scripts), so the console can't do them itself.
 */
function MobileAppCard({ school }: { school: PlatformSchoolDetail }) {
  const kit = mobileAppKit(school);
  const download = () => {
    if (!kit) return;
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(kit, null, 2)}\n`], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${kit.brand.slug}.app-kit.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Card className="xl:col-span-2">
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Smartphone className="size-4 text-primary" /> Mobile app
            {kit ? <Badge tone="primary">Own app</Badge> : <Badge>Common app</Badge>}
          </CardTitle>
          <CardDescription className="mt-1">
            {kit
              ? `${kit.brand.appName} in the Play Store and App Store: the school's name, icon and colour, and no school code to type.`
              : `Parents, students and staff use the common app and type the code ${school.code} when they sign in.`}
          </CardDescription>
        </div>
        {kit && (
          <Button variant="outline" size="sm" onClick={download}>
            <Download /> Download app kit
          </Button>
        )}
      </CardHeader>
      <CardContent className="pt-0">
        {!kit ? (
          <Note>
            For the school&apos;s own app in the stores, give it an <span className="font-medium">App name</span> above and save. This card then gives you the
            app kit and the steps to build it.
          </Note>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <dl className="divide-y">
              <Detail label="Name on the phone">
                {kit.brand.appName}
                {kit.brand.appName.length > MOBILE_APP_NAME_FITS && (
                  <span className="block text-xs text-muted-foreground">Home screens may cut it after {MOBILE_APP_NAME_FITS} characters.</span>
                )}
              </Detail>
              <Detail label="Store id">
                <span className="font-mono">{kit.brand.bundleId}</span>
              </Detail>
              <Detail label="School code">
                <span className="font-mono">{kit.brand.schoolCode}</span> <span className="text-muted-foreground">(built into the app)</span>
              </Detail>
              <Detail label="Update channel">
                <span className="font-mono">{kit.brand.updateChannel}</span>
              </Detail>
              <Detail label="Icon and splash">
                {kit.logoUrl ? (
                  "The logo, with the school's colour behind the splash"
                ) : (
                  <>
                    <Badge tone="warning">No logo yet</Badge> <span className="text-muted-foreground">Upload one above first: it becomes the app icon.</span>
                  </>
                )}
              </Detail>
            </dl>
            <div className="space-y-4 text-sm">
              <ol className="space-y-3">
                <Step n={1} title="Download the app kit">
                  The button above: <span className="font-mono">{kit.brand.slug}.app-kit.json</span>.
                </Step>
                <Step n={2} title="Put it into the code">
                  In <span className="font-mono">apps/mobile</span>, with the kit&apos;s path. It writes the brand file and the icon from the logo.
                  <Command text={`node scripts/add-brand.mjs ${kit.brand.slug}.app-kit.json`} />
                </Step>
                <Step n={3} title="Its EAS project, once">
                  The script prints the command; the project id goes into <span className="font-mono">brands/{kit.brand.slug}.json</span>.
                </Step>
                <Step n={4} title="Build it">
                  GitHub → Actions → Mobile release, brands <span className="font-mono">{kit.brand.slug}</span>. Or:
                  <Command text={`node scripts/build-brands.mjs --only ${kit.brand.slug}`} />
                </Step>
                <Step n={5} title="Send it to the Play Store and App Store" />
              </ol>
              <Note>Changed the app name, colour or logo? Download the kit again and repeat steps 2 and 4. Phones show the change after the store update.</Note>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Step({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{n}</span>
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="font-medium">{title}</div>
        {children && <div className="mt-0.5 text-muted-foreground">{children}</div>}
      </div>
    </li>
  );
}

function Command({ text }: { text: string }) {
  return (
    <div className="mt-1.5 flex items-center gap-2 rounded-lg border bg-muted/50 py-1 pr-1 pl-3 text-foreground">
      <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap">{text}</code>
      <CopyButton text={text} variant="ghost" />
    </div>
  );
}

function LogoCard({ school, canEdit, onChanged }: { school: PlatformSchoolDetail; canEdit: boolean; onChanged: (s: PlatformSchoolDetail) => void }) {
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
      const ticket = await api.post<UploadTicket>(`/platform/schools/${school.id}/logo/upload`, meta);
      const put = await fetch(ticket.url, { method: "PUT", headers: ticket.headers, body: file });
      if (!put.ok) throw new Error("upload");
      onChanged(await api.put<PlatformSchoolDetail>(`/platform/schools/${school.id}/logo`, { ...meta, key: ticket.key }));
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
      onChanged(await api.delete<PlatformSchoolDetail>(`/platform/schools/${school.id}/logo`));
      toast.success("Logo removed");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="self-start">
      <CardHeader className="block">
        <CardTitle>Logo</CardTitle>
        <CardDescription className="mt-1">Square works best, at least 256 pixels. PNG, JPG or WebP, up to 2 MB.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <div
          className="flex items-center gap-4 rounded-xl border border-dashed p-4"
          onDragOver={(e) => canEdit && e.preventDefault()}
          onDrop={(e) => {
            if (!canEdit) return;
            e.preventDefault();
            const file = e.dataTransfer.files[0];
            if (file) void upload(file);
          }}
        >
          <div style={brandStyle(school.brand.color)}>
            <SchoolMark name={school.name} logoUrl={school.brand.logoUrl} className="size-20 rounded-2xl text-2xl" />
          </div>
          <div className="min-w-0 text-sm text-muted-foreground">
            {school.brand.logoUrl ? "The school's logo, on sign-in screens, the app and receipts." : "No logo yet: the school's initials show on its colour."}
          </div>
        </div>
        {error && <Note tone="danger">{error}</Note>}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              type="file"
              accept={LOGO_TYPES.join(",")}
              className="hidden"
              onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])}
            />
            <Button variant="outline" onClick={() => input.current?.click()} loading={busy === "upload"}>
              <ImageUp /> {school.brand.logoUrl ? "Replace logo" : "Upload logo"}
            </Button>
            {school.brand.logoUrl && (
              <Button variant="ghost" onClick={() => void remove()} loading={busy === "remove"}>
                <Trash2 /> Remove
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
