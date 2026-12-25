"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, Download, FileSpreadsheet, Plus, Presentation, Search, UserPlus, UserRound, UserRoundX, UsersRound } from "lucide-react";
import { formatPhone, type StaffListItem, type StaffRoleOption } from "@erp/contracts";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select, StatCard, TBody, TD, TH, THead, TR, Table, cn, pluralize, toast } from "@erp/ui";
import { errorMessage } from "@/lib/api";
import { downloadFile } from "@/lib/files";
import { timeAgo } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { AddStaffDialog } from "./add-staff";
import { AssignClassDialog } from "./assign-class";
import { RoleTag, StaffName } from "./staff-form";

const STATUSES = [
  { v: "active", label: "Working" },
  { v: "suspended", label: "Suspended" },
  { v: "all", label: "All" },
] as const;
type StatusFilter = (typeof STATUSES)[number]["v"];

/** `adding`: opened from "Add a teacher", so the form comes up at once; closing it shows the list. */
export function StaffPage({ adding }: { adding?: boolean } = {}) {
  return (
    <RequirePermission permission="staff.view">
      <Staff addFirst={adding} />
    </RequirePermission>
  );
}

/** Lower-case letters and digits only, so "98100 00001", "+919810000001" and "EMP-14" all match what was typed. */
const plain = (v: string) => v.toLowerCase().replace(/[^a-z0-9@.]/g, "");

function matches(s: StaffListItem, q: string) {
  if (!q) return true;
  const needle = plain(q);
  const digits = q.replace(/\D/g, "");
  return (
    s.name.toLowerCase().includes(q.toLowerCase()) ||
    (s.employeeNo ? plain(s.employeeNo).includes(needle) : false) ||
    (s.email ? s.email.toLowerCase().includes(q.toLowerCase()) : false) ||
    (digits.length >= 3 && s.phone ? s.phone.replace(/\D/g, "").includes(digits) : false) ||
    (s.designation ? s.designation.toLowerCase().includes(q.toLowerCase()) : false)
  );
}

function Staff({ addFirst }: { addFirst?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { can } = useSession();
  const canManage = can("staff.manage");

  const roleId = params.get("roleId") ?? "";
  const status = (STATUSES.some((s) => s.v === params.get("status")) ? params.get("status") : "active") as StatusFilter;
  const [q, setQ] = React.useState(params.get("q") ?? "");
  const [adding, setAdding] = React.useState(Boolean(addFirst) && canManage);
  const canAssign = can("assignments.manage");
  const [assigning, setAssigning] = React.useState<StaffListItem | null>(null);
  const [exporting, setExporting] = React.useState(false);

  const setParam = React.useCallback(
    (changes: Record<string, string>) => {
      const next = new URLSearchParams(params);
      for (const [k, v] of Object.entries(changes)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
    },
    [params, pathname, router],
  );

  // the search is kept in the address after a pause, so a reload or the back button keeps it
  React.useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get("q") ?? "") !== q.trim()) setParam({ q: q.trim() });
    }, 400);
    return () => clearTimeout(t);
  }, [q, params, setParam]);

  // a school's staff is a few dozen to a few hundred people: one list, filtered here as you type
  const all = useApi<StaffListItem[]>("/staff", { status: "all" });
  const roles = useApi<StaffRoleOption[]>("/staff/roles");
  const everyone = all.data ?? [];
  const working = everyone.filter((s) => s.status === "active");
  const rows = everyone.filter((s) => (status === "all" || s.status === status) && (!roleId || s.role.id === roleId) && matches(s, q.trim()));
  const filtered = Boolean(roleId || q.trim() || status !== "active");

  const classTeachers = working.filter((s) => s.classTeacherOf.length).length;
  const teaching = working.filter((s) => s.classTeacherOf.length || s.subjects).length;
  const neverSignedIn = working.filter((s) => !s.lastSignInAt).length;

  const exportList = async () => {
    setExporting(true);
    try {
      const qs = new URLSearchParams(Object.entries({ q: q.trim(), roleId, status }).filter((e) => Boolean(e[1])));
      await downloadFile(`/staff/export?${qs}`, "Staff.xlsx");
      toast.success("Staff list exported");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Teachers"
        title="Teachers and staff"
        description="Teachers and office staff, their roles, and the classes and subjects each one teaches this year."
        actions={
          <>
            <Button variant="outline" onClick={() => void exportList()} loading={exporting} disabled={!rows.length}>
              <Download /> Export
            </Button>
            {canManage && (
              <Button variant="outline" asChild>
                <Link href="/imports?kind=staff">
                  <FileSpreadsheet /> Import from Excel
                </Link>
              </Button>
            )}
            {canManage && (
              <Button onClick={() => setAdding(true)} disabled={!roles.data}>
                <UserPlus /> Add staff
              </Button>
            )}
          </>
        }
      />

      {all.data && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Working here" value={working.length} icon={UsersRound} hint={pluralize(roles.data?.filter((r) => r.count).length ?? 0, "role")} />
          <StatCard label="Teaching this year" value={teaching} icon={Presentation} tone="info" hint="A class or a subject" />
          <StatCard label="Class teachers" value={classTeachers} icon={UserRound} tone="success" />
          <StatCard
            label="Not signed in yet"
            value={neverSignedIn}
            icon={UserRoundX}
            tone={neverSignedIn ? "warning" : "success"}
            hint={neverSignedIn ? "Remind them to open the app" : "Everyone has signed in"}
          />
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b p-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by name, mobile, email or employee number"
              className="pl-9"
              aria-label="Search staff"
            />
          </div>
          <Select value={roleId} onChange={(e) => setParam({ roleId: e.target.value })} className="lg:w-52" aria-label="Role">
            <option value="">All roles</option>
            {roles.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.count})
              </option>
            ))}
          </Select>
          <div className="inline-flex w-fit rounded-lg bg-muted p-1" role="tablist" aria-label="Status">
            {STATUSES.map((s) => (
              <button
                key={s.v}
                type="button"
                role="tab"
                aria-selected={status === s.v}
                onClick={() => setParam({ status: s.v === "active" ? "" : s.v })}
                className={cn(
                  "whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition",
                  status === s.v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {all.error ? (
          <ErrorState error={all.error} onRetry={all.reload} />
        ) : !all.data ? (
          <ListSkeleton className="p-4" rows={8} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={UsersRound}
            title={filtered ? "No one matches" : "No staff yet"}
            description={
              filtered ? "Try another name or number, or clear the filters." : "Add your teachers and office staff, or bring them in from an Excel sheet."
            }
            action={
              filtered ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setQ("");
                    router.replace(pathname);
                  }}
                >
                  Clear filters
                </Button>
              ) : canManage ? (
                <Button onClick={() => setAdding(true)}>
                  <UserPlus /> Add staff
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Name</TH>
                  <TH>Role</TH>
                  <TH className="hidden md:table-cell">Teaches</TH>
                  <TH className="hidden lg:table-cell">Mobile or email</TH>
                  <TH className="hidden xl:table-cell">Last signed in</TH>
                  <TH className="w-10">
                    <span className="sr-only">Open</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((s) => (
                  <StaffRow key={s.membershipId} s={s} onAssign={canAssign && s.status === "active" ? () => setAssigning(s) : undefined} />
                ))}
              </TBody>
            </Table>
            <div className="border-t px-5 py-3 text-sm text-muted-foreground">
              {filtered ? `${rows.length} of ${everyone.length}` : pluralize(rows.length, "person", "people")}
            </div>
          </>
        )}
      </Card>

      {assigning && (
        <AssignClassDialog
          open
          onOpenChange={(v) => !v && setAssigning(null)}
          teacher={{ membershipId: assigning.membershipId, name: assigning.name }}
          onSaved={all.reload}
        />
      )}

      {roles.data && (
        <AddStaffDialog
          open={adding}
          onOpenChange={(v) => {
            setAdding(v);
            if (!v && addFirst) router.replace("/staff");
          }}
          roles={roles.data}
          onAdded={(r) => {
            all.setData((list) => {
              const rest = (list ?? []).filter((x) => x.membershipId !== r.staff.membershipId);
              return [...rest, r.staff].sort((a, b) => a.name.localeCompare(b.name));
            });
            roles.reload();
          }}
        />
      )}
    </div>
  );
}

function StaffRow({ s, onAssign }: { s: StaffListItem; onAssign?: () => void }) {
  const router = useRouter();
  const href = `/staff/${s.membershipId}`;
  return (
    <TR className={cn("cursor-pointer", s.status === "suspended" && "opacity-70")} onClick={() => router.push(href)}>
      <TD>
        <Link href={href} className="block" onClick={(e) => e.stopPropagation()}>
          <StaffName s={s} />
        </Link>
      </TD>
      <TD>
        <RoleTag role={s.role} className="text-sm" />
      </TD>
      <TD className="hidden md:table-cell">
        <div className="flex max-w-xs flex-wrap items-center gap-1.5">
          {s.classTeacherOf.map((l) => (
            <Badge key={l} tone="primary" className="font-semibold">
              {l}
            </Badge>
          ))}
          {s.teaches.length > 0 && (
            <span className="truncate text-xs text-muted-foreground">
              {s.teaches.slice(0, 2).join(", ")}
              {s.teaches.length > 2 ? ` +${s.teaches.length - 2}` : ""} · {pluralize(s.subjects, "class", "classes")}
            </span>
          )}
          {!s.classTeacherOf.length && !s.subjects && !onAssign && <span className="text-muted-foreground">-</span>}
          {onAssign && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-primary-ink"
              onClick={(e) => {
                e.stopPropagation();
                onAssign();
              }}
              aria-label={`Assign a class to ${s.name}`}
            >
              <Plus className="size-3.5" /> Assign
            </Button>
          )}
        </div>
      </TD>
      <TD className="hidden lg:table-cell">
        <div className="truncate text-sm">{s.phone ? formatPhone(s.phone) : (s.email ?? "-")}</div>
        {s.phone && s.email && <div className="truncate text-xs text-muted-foreground">{s.email}</div>}
      </TD>
      <TD className="hidden whitespace-nowrap text-sm xl:table-cell">
        {s.lastSignInAt ? timeAgo(s.lastSignInAt) : <span className="text-warning">Not yet</span>}
      </TD>
      <TD className="w-10 text-muted-foreground">
        <ChevronRight className="size-4" />
      </TD>
    </TR>
  );
}
