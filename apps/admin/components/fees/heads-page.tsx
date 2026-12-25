"use client";
import * as React from "react";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, BadgePercent, MoreHorizontal, Pencil, Plus, Tags, Trash2 } from "lucide-react";
import {
  ConcessionBody,
  FEE_HEAD_APPLIES,
  FEE_HEAD_APPLIES_LABEL,
  FEE_HEAD_KINDS,
  FEE_HEAD_KIND_LABEL,
  FeeHeadBody,
  concessionText,
  type ConcessionMode,
  type ConcessionView,
  type FeeHeadApplies,
  type FeeHeadKind,
  type FeeHeadView,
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";
import { parseRupees } from "./shared";

export function HeadsPage() {
  return (
    <RequirePermission permission={["fees.view", "fees.manage"]}>
      <Heads />
    </RequirePermission>
  );
}

const APPLIES_HINT: Record<FeeHeadApplies, string> = {
  all: "Charged to every student in the class.",
  new_admissions: "Only for students admitted this year, such as an admission fee.",
  opted: "Only for the students the office adds, such as transport. Each can have their own amount.",
};

function Heads() {
  const { can } = useSession();
  const manage = can("fees.manage");
  const heads = useApi<FeeHeadView[]>("/fees/heads");
  const concessions = useApi<ConcessionView[]>("/fees/concessions");
  const [editHead, setEditHead] = React.useState<FeeHeadView | "new" | null>(null);
  const [editConcession, setEditConcession] = React.useState<ConcessionView | "new" | null>(null);
  const [removing, setRemoving] = React.useState<FeeHeadView | null>(null);
  const [removingC, setRemovingC] = React.useState<ConcessionView | null>(null);

  const active = (heads.data ?? []).filter((h) => !h.archived);
  const archived = (heads.data ?? []).filter((h) => h.archived);

  const move = async (i: number, by: -1 | 1) => {
    const ids = active.map((h) => h.id);
    const j = i + by;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    // show the new order at once; the API answers with the saved one
    heads.setData((prev) => prev && [...ids.map((id) => prev.find((h) => h.id === id)!), ...prev.filter((h) => h.archived)]);
    try {
      heads.setData(await api.put<FeeHeadView[]>("/fees/heads/order", { ids }));
    } catch (e) {
      toast.error(errorMessage(e));
      heads.reload();
    }
  };

  const restore = async (h: FeeHeadView) => {
    try {
      heads.setData(await api.post<FeeHeadView[]>(`/fees/heads/${h.id}/restore`));
      toast.success(`${h.name} is back`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const headName = (id: string) => heads.data?.find((h) => h.id === id)?.name;

  return (
    <div className="pb-10">
      <PageHeader title="Fee types and concessions" description="The school's fee heads, the order they appear in on plans and receipts, and the concessions the office can give." />

      <div className="grid gap-6 xl:grid-cols-2">
        <section aria-labelledby="heads-title" className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h2 id="heads-title" className="text-base font-semibold">
                Fee heads
              </h2>
              <p className="text-sm text-muted-foreground">Tuition, transport, admission: each is a column in the class fee plans.</p>
            </div>
            {manage && (
              <Button size="sm" onClick={() => setEditHead("new")}>
                <Plus /> Add a head
              </Button>
            )}
          </div>

          {heads.error && !heads.data ? (
            <ErrorState error={heads.error} onRetry={heads.reload} />
          ) : !heads.data ? (
            <Skeleton className="h-72" />
          ) : active.length === 0 ? (
            <Card>
              <EmptyState
                icon={Tags}
                title="No fee heads yet"
                description="Start with Tuition. Add Transport, Admission or Exam fee as the school charges them."
                action={
                  manage && (
                    <Button onClick={() => setEditHead("new")}>
                      <Plus /> Add the first head
                    </Button>
                  )
                }
              />
            </Card>
          ) : (
            <Card className="divide-y overflow-hidden p-0">
              {active.map((h, i) => (
                <div key={h.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-semibold tabular-nums text-primary-ink">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">{h.name}</span>
                      <Badge tone="outline">{FEE_HEAD_KIND_LABEL[h.kind]}</Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {FEE_HEAD_APPLIES_LABEL[h.applies]}
                      {h.used ? " · in use" : ""}
                    </p>
                  </div>
                  {manage && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button size="icon-sm" variant="ghost" aria-label={`Move ${h.name} up`} disabled={i === 0} onClick={() => void move(i, -1)}>
                        <ArrowUp className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-8"
                        aria-label={`Move ${h.name} down`}
                        disabled={i === active.length - 1}
                        onClick={() => void move(i, 1)}
                      >
                        <ArrowDown className="size-4" />
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="icon-sm" variant="ghost" aria-label={`More for ${h.name}`}>
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setEditHead(h)}>
                            <Pencil /> Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem tone="danger" onSelect={() => setRemoving(h)}>
                            {h.used ? <Archive /> : <Trash2 />} {h.used ? "Archive" : "Delete"}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>
              ))}
            </Card>
          )}

          {archived.length > 0 && (
            <details className="group rounded-xl border bg-card/60 px-4 py-3 text-sm">
              <summary className="cursor-pointer select-none font-medium text-muted-foreground">Archived heads ({archived.length})</summary>
              <ul className="mt-3 space-y-2">
                {archived.map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">
                      {h.name} <span className="text-xs">· {FEE_HEAD_KIND_LABEL[h.kind]}</span>
                    </span>
                    {manage && (
                      <Button size="sm" variant="ghost" onClick={() => void restore(h)}>
                        <ArchiveRestore /> Restore
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <section aria-labelledby="concessions-title" className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h2 id="concessions-title" className="text-base font-semibold">
                Concessions
              </h2>
              <p className="text-sm text-muted-foreground">Sibling, staff ward or merit: given to a student on their fee page.</p>
            </div>
            {manage && (
              <Button size="sm" variant="outline" onClick={() => setEditConcession("new")} disabled={!active.length}>
                <Plus /> Add a concession
              </Button>
            )}
          </div>

          {concessions.error && !concessions.data ? (
            <ErrorState error={concessions.error} onRetry={concessions.reload} />
          ) : !concessions.data ? (
            <Skeleton className="h-72" />
          ) : concessions.data.filter((c) => !c.archived).length === 0 ? (
            <Card>
              <EmptyState
                icon={BadgePercent}
                title="No concessions yet"
                description="A percentage or a fixed amount off some fees or all of them. Students get them on their fee page."
                action={
                  manage &&
                  active.length > 0 && (
                    <Button variant="outline" onClick={() => setEditConcession("new")}>
                      <Plus /> Add a concession
                    </Button>
                  )
                }
              />
            </Card>
          ) : (
            <Card className="divide-y overflow-hidden p-0">
              {concessions.data
                .filter((c) => !c.archived)
                .map((c) => (
                  <div key={c.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-success-soft text-success">
                      <BadgePercent className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{c.name}</div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {c.text} · {c.students ? pluralize(c.students, "student") : "No students yet"}
                      </p>
                    </div>
                    {manage && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="icon-sm" variant="ghost" aria-label={`More for ${c.name}`}>
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setEditConcession(c)}>
                            <Pencil /> Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem tone="danger" onSelect={() => setRemovingC(c)}>
                            {c.students ? <Archive /> : <Trash2 />} {c.students ? "Stop offering" : "Delete"}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                ))}
            </Card>
          )}
          {concessions.data?.some((c) => c.archived) && (
            <p className="px-1 text-xs text-muted-foreground">
              No longer offered:{" "}
              {concessions.data
                .filter((c) => c.archived)
                .map((c) => `${c.name} (${pluralize(c.students, "student")} still have it)`)
                .join(", ")}
            </p>
          )}
        </section>
      </div>

      <HeadDialog
        head={editHead}
        onClose={() => setEditHead(null)}
        onSaved={(list, name) => {
          heads.setData(list);
          toast.success(`${name} saved`);
        }}
      />
      <ConcessionDialog
        concession={editConcession}
        heads={active}
        onClose={() => setEditConcession(null)}
        onSaved={(list, name) => {
          concessions.setData(list);
          toast.success(`${name} saved`);
        }}
        headName={headName}
      />
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(v) => !v && setRemoving(null)}
        title={removing?.used ? `Archive ${removing.name}?` : `Delete ${removing?.name}?`}
        description={
          removing?.used
            ? "It is in a fee plan or on receipts, so it stays on those. New plans won't offer it. You can restore it later."
            : "No plan or receipt uses it, so it goes for good."
        }
        confirmLabel={removing?.used ? "Archive" : "Delete"}
        onConfirm={async () => {
          if (!removing) return;
          heads.setData(await api.delete<FeeHeadView[]>(`/fees/heads/${removing.id}`));
          toast.success(removing.used ? `${removing.name} archived` : `${removing.name} deleted`);
        }}
      />
      <ConfirmDialog
        open={Boolean(removingC)}
        onOpenChange={(v) => !v && setRemovingC(null)}
        title={removingC?.students ? `Stop offering ${removingC.name}?` : `Delete ${removingC?.name}?`}
        description={
          removingC?.students
            ? `The ${pluralize(removingC.students, "student")} who have it keep it this year. It won't be offered to anyone else.`
            : "No student has it, so it goes for good."
        }
        confirmLabel={removingC?.students ? "Stop offering" : "Delete"}
        onConfirm={async () => {
          if (!removingC) return;
          concessions.setData(await api.delete<ConcessionView[]>(`/fees/concessions/${removingC.id}`));
          toast.success(removingC.students ? `${removingC.name} is no longer offered` : `${removingC.name} deleted`);
        }}
      />
    </div>
  );
}

function HeadDialog({
  head,
  onClose,
  onSaved,
}: {
  head: FeeHeadView | "new" | null;
  onClose: () => void;
  onSaved: (list: FeeHeadView[], name: string) => void;
}) {
  const [name, setName] = React.useState("");
  const [kind, setKind] = React.useState<FeeHeadKind>("tuition");
  const [applies, setApplies] = React.useState<FeeHeadApplies>("all");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);

  const [was, setWas] = React.useState<typeof head>(null);
  if (head !== was) {
    setWas(head);
    if (head) {
      setName(head === "new" ? "" : head.name);
      setKind(head === "new" ? "tuition" : head.kind);
      setApplies(head === "new" ? "all" : head.applies);
      setErrors({});
    }
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { name, kind, applies };
    const c = check(FeeHeadBody, body);
    if (!c.ok) return setErrors(c.errors);
    setBusy(true);
    try {
      const list = head === "new" ? await api.post<FeeHeadView[]>("/fees/heads", body) : await api.patch<FeeHeadView[]>(`/fees/heads/${head!.id}`, body);
      onSaved(list, c.data.name);
      onClose();
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? { _: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(head)} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{head === "new" ? "Add a fee head" : "Edit fee head"}</DialogTitle>
            <DialogDescription>A head is one kind of fee. Its amounts are set per class in the fee plans.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <Field label="Name" error={errors.name} required>
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Tuition fee" autoFocus />
            </Field>
            <Field label="Kind" error={errors.kind}>
              <Select value={kind} onChange={(e) => setKind(e.target.value as FeeHeadKind)}>
                {FEE_HEAD_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {FEE_HEAD_KIND_LABEL[k]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-[13px] font-medium">Who pays it</legend>
            {FEE_HEAD_APPLIES.map((a) => (
              <label
                key={a}
                className={cn(
                  "flex cursor-pointer gap-3 rounded-xl border px-3.5 py-3 transition hover:bg-muted/40",
                  applies === a && "border-primary-ink bg-primary/5 ring-2 ring-primary-ink/15",
                )}
              >
                <input type="radio" name="applies" className="mt-1 accent-[var(--primary)]" checked={applies === a} onChange={() => setApplies(a)} />
                <span>
                  <span className="block text-sm font-medium">{FEE_HEAD_APPLIES_LABEL[a]}</span>
                  <span className="block text-xs text-muted-foreground">{APPLIES_HINT[a]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {errors._ && <Note tone="danger">{errors._}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {head === "new" ? "Add head" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConcessionDialog({
  concession,
  heads,
  onClose,
  onSaved,
  headName,
}: {
  concession: ConcessionView | "new" | null;
  heads: FeeHeadView[];
  onClose: () => void;
  onSaved: (list: ConcessionView[], name: string) => void;
  headName: (id: string) => string | undefined;
}) {
  const [name, setName] = React.useState("");
  const [mode, setMode] = React.useState<ConcessionMode>("percent");
  const [value, setValue] = React.useState("");
  const [headIds, setHeadIds] = React.useState<string[]>([]);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);

  const [was, setWas] = React.useState<typeof concession>(null);
  if (concession !== was) {
    setWas(concession);
    if (concession) {
      const c = concession === "new" ? null : concession;
      setName(c?.name ?? "");
      setMode(c?.mode ?? "percent");
      setValue(c ? String(c.value) : "");
      setHeadIds(c?.headIds ?? []);
      setErrors({});
    }
  }

  const n = parseRupees(value);
  const preview = n && !Number.isNaN(n) ? concessionText({ mode, value: n, headIds }, headName) : null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { name, mode, value: n ?? NaN, headIds };
    if (n === null || Number.isNaN(n)) return setErrors({ value: mode === "percent" ? "Enter a percentage." : "Enter the amount in whole rupees." });
    const c = check(ConcessionBody, body);
    if (!c.ok) return setErrors(c.errors);
    setBusy(true);
    try {
      const list =
        concession === "new"
          ? await api.post<ConcessionView[]>("/fees/concessions", body)
          : await api.patch<ConcessionView[]>(`/fees/concessions/${concession!.id}`, body);
      onSaved(list, c.data.name);
      onClose();
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? { _: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) => setHeadIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  return (
    <Dialog open={Boolean(concession)} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{concession === "new" ? "Add a concession" : "Edit concession"}</DialogTitle>
            <DialogDescription>
              {concession !== "new" && concession?.students
                ? `${pluralize(concession.students, "student")} have it. A change applies to what they owe from now on.`
                : "Give it to students on their fee page. Every change is in the audit log."}
            </DialogDescription>
          </DialogHeader>
          <Field label="Name" error={errors.name} required>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Sibling concession" autoFocus />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Takes off">
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label="Takes off">
                {(["percent", "amount"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    onClick={() => setMode(m)}
                    className={cn("h-8 rounded-lg text-sm font-medium text-muted-foreground transition", mode === m && "bg-card text-foreground shadow-soft")}
                  >
                    {m === "percent" ? "A percentage" : "An amount"}
                  </button>
                ))}
              </div>
            </Field>
            <Field label={mode === "percent" ? "Percentage" : "Amount per instalment"} error={errors.value} required htmlFor="concession-value">
              <div className="relative">
                {mode === "amount" && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">₹</span>}
                <Input
                  id="concession-value"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  inputMode="numeric"
                  className={cn("tabular-nums", mode === "amount" && "pl-7", mode === "percent" && "pr-8")}
                  placeholder={mode === "percent" ? "10" : "500"}
                />
                {mode === "percent" && (
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">%</span>
                )}
              </div>
            </Field>
          </div>
          <Field label="On which fees" hint="Pick none for every fee.">
            <div className="flex flex-wrap gap-2">
              {heads.map((h) => {
                const on = headIds.includes(h.id);
                return (
                  <button
                    key={h.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(h.id)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-sm transition",
                      on ? "border-primary-ink bg-primary/10 font-medium text-primary-ink" : "text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {h.name}
                  </button>
                );
              })}
            </div>
          </Field>
          {preview && (
            <div className="rounded-xl bg-success-soft px-3.5 py-2.5 text-sm text-success">
              <span className="font-medium">{preview}</span>
            </div>
          )}
          {errors._ && <Note tone="danger">{errors._}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {concession === "new" ? "Add concession" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
