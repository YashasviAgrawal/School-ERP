"use client";
import * as React from "react";
import { Apple, Globe, Pencil, Plus, School, Smartphone, TriangleAlert } from "lucide-react";
import {
  APP_PLATFORM_LABEL,
  AppBrandSlug,
  AppClientBody,
  AppReleaseBody,
  COMMON_APP,
  belowVersion,
  compareVersions,
  type AppPlatform,
  type AppReleaseApp,
  type AppReleaseList,
  type AppReleaseRow,
  type PlatformSchool,
} from "@erp/contracts";
import {
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  PageHeader,
  Select,
  Textarea,
  cn,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note, number } from "./bits";
import { ErrorState, ListSkeleton } from "./page-state";

const ICON: Record<AppPlatform, typeof Smartphone> = { android: Smartphone, ios: Apple, web: Globe };

const appName = (app: { brand: string; client: AppReleaseApp["client"] }) =>
  app.client?.name ?? (app.brand === COMMON_APP ? "The common app" : `${app.brand} (a school's own app)`);

function when(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * The apps: which school each one reaches (the design's app_clients: a
 * school's own app reaches that school alone, the common app every school),
 * and for each platform the oldest version that still works (older ones see
 * "Please update") and the newest one out (older ones see a banner).
 */
export function AppReleases() {
  const { is } = useSession();
  const canEdit = is("super_admin");
  const { data, error, reload } = useApi<AppReleaseList>("/platform/app-releases");
  const [editing, setEditing] = React.useState<AppReleaseRow | null>(null);
  // the app whose details are open; "new" to register one
  const [details, setDetails] = React.useState<AppReleaseApp | "new" | null>(null);

  return (
    <div>
      <PageHeader
        eyebrow="Platform"
        title="Apps"
        description="The common app reaches every school; a school's own app reaches that school alone, and the server keeps everyone who signs in with it there. Below each app, which versions still work: older than the oldest that works see “Please update”, behind the newest see a banner they can close."
        actions={
          canEdit && (
            <Button onClick={() => setDetails("new")}>
              <Plus /> Register an app
            </Button>
          )
        }
      />
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton rows={3} />
      ) : (
        <div className="space-y-5">
          {data.apps.map((app) => (
            <AppCard key={app.brand} app={app} days={data.days} canEdit={canEdit} onEdit={setEditing} onDetails={() => setDetails(app)} />
          ))}
          <p className="text-xs text-muted-foreground">
            In use: phones and browsers signed in with the app in the last {data.days} days. Register a school&apos;s own app before its first build goes out:
            until then it can&apos;t sign anyone in.
          </p>
        </div>
      )}
      <ReleaseDialog row={editing} apps={data?.apps ?? []} onClose={() => setEditing(null)} onSaved={reload} />
      <ClientDialog app={details} registered={data?.apps.filter((a) => a.client).map((a) => a.brand) ?? []} onClose={() => setDetails(null)} onSaved={reload} />
    </div>
  );
}

function AppCard({
  app,
  days,
  canEdit,
  onEdit,
  onDetails,
}: {
  app: AppReleaseApp;
  days: number;
  canEdit: boolean;
  onEdit: (r: AppReleaseRow) => void;
  onDetails: () => void;
}) {
  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b px-6 py-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight">{appName(app)}</h2>
              <span className="font-mono text-xs text-muted-foreground">{app.brand}</span>
            </div>
            <Reach app={app} />
            <p className="text-xs text-muted-foreground">
              {app.schools.length ? `Used at ${app.schools.join(", ")}` : `Nobody signed in with it in the last ${days} days`}
            </p>
          </div>
          {canEdit && (
            <Button
              variant={app.client ? "outline" : "default"}
              size="sm"
              onClick={onDetails}
              aria-label={`${app.client ? "Details of" : "Register"} ${appName(app)}`}
            >
              {app.client ? (
                <>
                  <Pencil /> App details
                </>
              ) : (
                <>
                  <Plus /> Register
                </>
              )}
            </Button>
          )}
        </div>
        <ul className="divide-y">
          {app.platforms.map((r) => (
            <PlatformRow key={r.platform} row={r} canEdit={canEdit} onEdit={() => onEdit(r)} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/** Which school the app reaches, in a word, or why it reaches none. */
function Reach({ app }: { app: AppReleaseApp }) {
  if (!app.client)
    return (
      <p className="flex items-center gap-1.5 text-sm font-medium text-danger">
        <TriangleAlert className="size-4 shrink-0" aria-hidden /> Not registered: it can&apos;t sign anyone in
      </p>
    );
  return (
    <p className="flex items-center gap-1.5 text-sm">
      {app.client.school ? (
        <>
          <School className="size-4 shrink-0 text-primary-ink" aria-hidden />
          <span>
            Reaches <span className="font-medium">{app.client.school.name}</span> only
          </span>
        </>
      ) : (
        <>
          <Globe className="size-4 shrink-0 text-primary-ink" aria-hidden />
          <span>Reaches every school</span>
        </>
      )}
    </p>
  );
}

function PlatformRow({ row, canEdit, onEdit }: { row: AppReleaseRow; canEdit: boolean; onEdit: () => void }) {
  const Icon = ICON[row.platform];
  const total = row.inUse.reduce((n, v) => n + v.count, 0);
  const blocked = belowVersion(row.inUse, row.minVersion);
  const behind = belowVersion(row.inUse, row.latestVersion) - blocked;
  const label = APP_PLATFORM_LABEL[row.platform];
  return (
    <li className="grid gap-4 px-6 py-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] md:items-center">
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0">
          <div className="font-medium">{label}</div>
          <div className="text-xs text-muted-foreground">
            {row.minVersion || row.latestVersion ? (
              <>
                {row.minVersion ? `Works from ${row.minVersion}` : "Every version works"}
                {row.latestVersion ? ` · newest ${row.latestVersion}` : ""}
              </>
            ) : (
              "No rule: every version works"
            )}
          </div>
        </div>
      </div>
      <div className="min-w-0 space-y-2">
        {total === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody on this yet.</p>
        ) : (
          <>
            <VersionBar row={row} total={total} />
            <p className="text-xs text-muted-foreground">
              {number(total)} in use
              {blocked > 0 && <span className="font-medium text-danger"> · {number(blocked)} must update</span>}
              {behind > 0 && <span> · {number(behind)} see the new version banner</span>}
            </p>
          </>
        )}
        {row.updatedAt && (
          <p className="text-xs text-muted-foreground">
            Changed {when(row.updatedAt)}
            {row.updatedBy ? ` by ${row.updatedBy}` : ""}
          </p>
        )}
      </div>
      {canEdit && (
        <Button variant="outline" size="sm" onClick={onEdit} aria-label={`Change ${label} versions`}>
          <Pencil /> Change
        </Button>
      )}
    </li>
  );
}

/** One bar per version in use, longest for the most used; red for versions that must update, amber for those behind the newest. */
function VersionBar({ row, total }: { row: AppReleaseRow; total: number }) {
  return (
    <ul className="space-y-1" aria-label={`Versions in use on ${APP_PLATFORM_LABEL[row.platform]}`}>
      {row.inUse.slice(0, 5).map((v) => {
        const old = row.minVersion && compareVersions(v.version, row.minVersion) < 0;
        const behind = !old && row.latestVersion && compareVersions(v.version, row.latestVersion) < 0;
        return (
          <li key={v.version} className="flex items-center gap-2 text-xs">
            <span className="w-14 shrink-0 font-mono tabular-nums">{v.version}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
              <span
                className={cn("block h-full rounded-full", old ? "bg-danger" : behind ? "bg-warning" : "bg-success")}
                style={{ width: `${Math.max(4, Math.round((v.count / total) * 100))}%` }}
              />
            </span>
            <span className="w-10 shrink-0 text-right tabular-nums text-muted-foreground">{number(v.count)}</span>
          </li>
        );
      })}
    </ul>
  );
}

type Form = { minVersion: string; latestVersion: string; storeUrl: string; note: string };
const formOf = (r: AppReleaseRow | null): Form => ({
  minVersion: r?.minVersion ?? "",
  latestVersion: r?.latestVersion ?? "",
  storeUrl: r?.storeUrl ?? "",
  note: r?.note ?? "",
});

function ReleaseDialog({ row, apps, onClose, onSaved }: { row: AppReleaseRow | null; apps: AppReleaseApp[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = React.useState<Form>(() => formOf(row));
  const [last, setLast] = React.useState(row);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  if (row !== last) {
    setLast(row);
    setF(formOf(row));
    setError(null);
  }
  const web = row?.platform === "web";
  const body = {
    minVersion: f.minVersion.trim() || null,
    latestVersion: f.latestVersion.trim() || null,
    storeUrl: web ? null : f.storeUrl.trim() || null,
    note: f.note.trim() || null,
  };
  const parsed = AppReleaseBody.safeParse(body);
  // how many people this rule would stop, against how many it stops today
  const willBlock = row && parsed.success ? belowVersion(row.inUse, body.minVersion) : 0;
  const blocksNow = row ? belowVersion(row.inUse, row.minVersion) : 0;
  const raising = willBlock > blocksNow;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!row) return;
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the versions.");
    setBusy(true);
    try {
      await api.put(`/platform/app-releases/${row.brand}/${row.platform}`, body);
      toast.success(`${APP_PLATFORM_LABEL[row.platform]} versions saved`);
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(row)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{row ? `${APP_PLATFORM_LABEL[row.platform]} versions` : ""}</DialogTitle>
            <DialogDescription>
              {row && (
                <span className="block font-medium text-foreground">
                  {appName({ brand: row.brand, client: apps.find((a) => a.brand === row.brand)?.client ?? null })}
                </span>
              )}
              {web
                ? "The web app updates when the page is reloaded; people on an older page are asked to reload."
                : "Raise the oldest version that works only once the new version is in the store, and after the old API version's end date."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Oldest version that works" hint="Older ones must update. Empty: every version works.">
              <Input
                value={f.minVersion}
                onChange={(e) => setF({ ...f, minVersion: e.target.value })}
                placeholder="1.2.0"
                className="font-mono"
                inputMode="decimal"
              />
            </Field>
            <Field label="Newest version" hint="Older ones see a banner they can close.">
              <Input
                value={f.latestVersion}
                onChange={(e) => setF({ ...f, latestVersion: e.target.value })}
                placeholder="1.4.0"
                className="font-mono"
                inputMode="decimal"
              />
            </Field>
            {!web && (
              <Field
                label={row?.platform === "ios" ? "App Store link" : "Play Store link"}
                className="sm:col-span-2"
                hint="Where the Update button takes people."
              >
                <Input
                  value={f.storeUrl}
                  onChange={(e) => setF({ ...f, storeUrl: e.target.value })}
                  placeholder={row?.platform === "ios" ? "https://apps.apple.com/in/app/…" : "https://play.google.com/store/apps/details?id=…"}
                  inputMode="url"
                />
              </Field>
            )}
            <Field label="A line for people (optional)" className="sm:col-span-2" hint="Shown with the update, e.g. what is new or why it is needed.">
              <Textarea
                value={f.note}
                onChange={(e) => setF({ ...f, note: e.target.value })}
                rows={2}
                maxLength={300}
                placeholder="Fees can now be paid by UPI."
              />
            </Field>
          </div>
          {raising && (
            <Note tone="warning" title={`${number(willBlock)} ${willBlock === 1 ? "phone" : "phones"} will have to update`}>
              Signed in lately on an older version: they will see “Please update” and can&apos;t use the app until they do. Anything saved on the phone stays.
            </Note>
          )}
          {!raising && row && body.minVersion === null && row.minVersion && (
            <Note tone="info">Every version will work again, including those older than {row.minVersion}.</Note>
          )}
          {error && <Note tone="danger">{error}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy} variant={raising ? "destructive" : "default"}>
              {raising ? `Save: ${number(willBlock)} must update` : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Register an app, or change its name and school. The brand is the name of its
 * build file (apps/mobile/brands/<brand>.json) and can't be changed once
 * registered; the common app always reaches every school.
 */
function ClientDialog({
  app,
  registered,
  onClose,
  onSaved,
}: {
  app: AppReleaseApp | "new" | null;
  registered: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = app === "new";
  const current = app && app !== "new" ? app : null;
  const isCommon = current?.brand === COMMON_APP;
  const [brand, setBrand] = React.useState("");
  const [name, setName] = React.useState("");
  const [schoolId, setSchoolId] = React.useState("");
  const [last, setLast] = React.useState(app);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  if (app !== last) {
    setLast(app);
    setBrand(current?.brand ?? "");
    setName(current?.client?.name ?? "");
    setSchoolId(current?.client?.school?.id ?? "");
    setError(null);
    setRemoving(false);
  }
  const { data: schools } = useApi<PlatformSchool[]>(app && !isCommon ? "/platform/schools" : null);
  const open = (schools ?? []).filter((s) => s.status !== "archived");
  const school = open.find((s) => s.id === schoolId);
  const slug = (isNew ? brand : (current?.brand ?? "")).trim();

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isNew) {
      if (!AppBrandSlug.safeParse(slug).success) return setError("The app's id is its build file's name: small letters, digits and dashes, like stanthony.");
      // one already registered is changed from its own details, not registered over
      if (registered.includes(slug)) return setError("That app is already registered. Open its details on this page to change it.");
    }
    const body = { name: name.trim(), schoolId: isCommon ? null : schoolId || null };
    const parsed = AppClientBody.safeParse(body);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the details.");
    if (!isCommon && !body.schoolId) return setError("Pick the school this app is for.");
    setBusy(true);
    try {
      await api.put(`/platform/app-clients/${slug}`, parsed.data);
      toast.success(current?.client ? `${parsed.data.name} saved` : `${parsed.data.name} registered`);
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!current) return;
    setBusy(true);
    try {
      await api.delete(`/platform/app-clients/${current.brand}`);
      toast.success(`${appName(current)} taken off the list`);
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(app)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{isNew ? "Register an app" : current?.client ? "App details" : "Register this app"}</DialogTitle>
            <DialogDescription>
              {isCommon
                ? "The common app reaches every school: people see each school they belong to."
                : "A school's own app opens straight to its school. Everyone who signs in with it gets that school alone, even if they also belong to another."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            {isNew ? (
              <Field label="App id" hint="The name of its build file, apps/mobile/brands/<id>.json. It can't be changed later.">
                <Input value={brand} onChange={(e) => setBrand(e.target.value.toLowerCase())} placeholder="stanthony" className="font-mono" autoFocus />
              </Field>
            ) : (
              <div className="text-sm">
                <span className="text-muted-foreground">App id </span>
                <span className="font-mono">{current?.brand}</span>
              </div>
            )}
            <Field label="App name" hint="As it shows under the icon on the phone.">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="St. Anthony's School" maxLength={60} />
            </Field>
            {!isCommon && (
              <Field label="School it reaches" hint="Only this school's parents, teachers and students can sign in with it.">
                <Select value={schoolId} onChange={(e) => setSchoolId(e.target.value)} aria-label="School it reaches">
                  <option value="">{schools ? "Pick a school" : "Loading schools…"}</option>
                  {open.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          {current?.client?.school && school && school.id !== current.client.school.id && (
            <Note tone="warning" title="Everyone signed in with it moves out">
              People signed in to {current.client.school.name} with this app are signed out within a quarter of an hour. Only {school.name}&apos;s people can
              sign in with it after this.
            </Note>
          )}
          {removing && current && (
            <Note tone="danger" title={`Take ${appName(current)} off the list?`}>
              It won&apos;t sign anyone in, and everyone signed in with it is signed out within a quarter of an hour. Register it again to bring it back.
            </Note>
          )}
          {error && <Note tone="danger">{error}</Note>}
          <DialogFooter className="sm:justify-between">
            {current?.client && !isCommon ? (
              removing ? (
                <Button type="button" variant="destructive" disabled={busy} onClick={remove}>
                  Yes, take it off
                </Button>
              ) : (
                <Button type="button" variant="ghost" className="text-danger" onClick={() => setRemoving(true)}>
                  Take off the list
                </Button>
              )
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {current?.client ? "Save" : "Register"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
