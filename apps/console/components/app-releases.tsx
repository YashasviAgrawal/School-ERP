"use client";
import * as React from "react";
import { Apple, Globe, Pencil, Smartphone } from "lucide-react";
import {
  APP_PLATFORM_LABEL,
  AppReleaseBody,
  belowVersion,
  compareVersions,
  type AppPlatform,
  type AppReleaseApp,
  type AppReleaseList,
  type AppReleaseRow,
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

const appName = (brand: string) => (brand === "common" ? "The common app" : `${brand} (a school's own app)`);

function when(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Keeping the apps up to date: for each app and platform, the oldest version
 * that still works (older ones see "Please update") and the newest one out
 * (older ones see a banner they can close).
 */
export function AppReleases() {
  const { is } = useSession();
  const canEdit = is("super_admin");
  const { data, error, reload } = useApi<AppReleaseList>("/platform/app-releases");
  const [editing, setEditing] = React.useState<AppReleaseRow | null>(null);

  return (
    <div>
      <PageHeader
        eyebrow="Platform"
        title="App versions"
        description="Which versions of the apps still work. People on a version older than the oldest that works see “Please update” and can't go on until they do; people behind the newest see a banner they can close."
      />
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton rows={3} />
      ) : (
        <div className="space-y-5">
          {data.apps.map((app) => (
            <AppCard key={app.brand} app={app} days={data.days} canEdit={canEdit} onEdit={setEditing} />
          ))}
          <p className="text-xs text-muted-foreground">
            In use: phones and browsers signed in with the app in the last {data.days} days. A school&apos;s own app shows here once someone signs in with it,
            or once it has a rule.
          </p>
        </div>
      )}
      <ReleaseDialog row={editing} onClose={() => setEditing(null)} onSaved={reload} />
    </div>
  );
}

function AppCard({ app, days, canEdit, onEdit }: { app: AppReleaseApp; days: number; canEdit: boolean; onEdit: (r: AppReleaseRow) => void }) {
  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-6 py-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight">{appName(app.brand)}</h2>
            <p className="text-xs text-muted-foreground">
              {app.schools.length ? `Used at ${app.schools.join(", ")}` : `Nobody signed in with it in the last ${days} days`}
            </p>
          </div>
          <span className="font-mono text-xs text-muted-foreground">{app.brand}</span>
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

function ReleaseDialog({ row, onClose, onSaved }: { row: AppReleaseRow | null; onClose: () => void; onSaved: () => void }) {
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
              {row && <span className="block font-medium text-foreground">{appName(row.brand)}</span>}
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
