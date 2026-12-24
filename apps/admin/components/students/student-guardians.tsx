"use client";
import * as React from "react";
import Link from "next/link";
import { Lock, MoreHorizontal, Phone, Plus, Smartphone, Star, Trash2 } from "lucide-react";
import { GuardianInput, RELATION_LABEL, formatPhone, type GuardianRelation, type GuardianView, type StudentDetail } from "@erp/contracts";
import {
  Avatar,
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { apiFieldErrors, check, type FieldErrors } from "@/lib/forms";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { GuardianRow, newGuardian, type GuardianDraft } from "./guardian-row";

/** The child's parents and guardians: who's called first, who has signed in, and their other children here. */
export function GuardiansPanel({ s, canManage, onChanged }: { s: StudentDetail; canManage: boolean; onChanged: (s: StudentDetail) => void }) {
  const [adding, setAdding] = React.useState<GuardianDraft | null>(null);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [removing, setRemoving] = React.useState<GuardianView | null>(null);

  const patch = async (g: GuardianView, body: { relation?: GuardianRelation; primary?: true }, done: string) => {
    try {
      onChanged(await api.patch<StudentDetail>(`/students/${s.id}/guardians/${g.id}`, body));
      toast.success(done);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const add = async () => {
    if (!adding) return;
    const body = { name: adding.name, phone: adding.phone, relation: adding.relation, primary: adding.primary || undefined };
    const v = check(GuardianInput, body);
    if (!v.ok) return setErrors(Object.fromEntries(Object.entries(v.errors).map(([k, m]) => [`guardians.0.${k}`, m])));
    setErrors({});
    setError(null);
    setBusy(true);
    try {
      onChanged(await api.post<StudentDetail>(`/students/${s.id}/guardians`, body));
      toast.success(`${adding.name.trim()} added`);
      setAdding(null);
    } catch (e) {
      const f = apiFieldErrors(e);
      if (f) setErrors(Object.fromEntries(Object.entries(f).map(([k, m]) => [`guardians.0.${k}`, m])));
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {s.guardians.map((g) => (
          <Card key={g.id} className={g.primary ? "border-primary-ink/30" : undefined}>
            <div className="flex items-start gap-3 p-5">
              <Avatar name={g.name} size={44} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{g.name}</span>
                  <Badge tone="outline">{RELATION_LABEL[g.relation]}</Badge>
                  {g.primary && (
                    <Badge tone="primary">
                      <Star className="fill-current" /> Called first
                    </Badge>
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  {g.phone && (
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="size-3.5" />
                      {g.phoneMasked ? (
                        <Tooltip content="Your role doesn't show parents' full numbers">
                          <span className="inline-flex items-center gap-1">
                            {g.phone} <Lock className="size-3" />
                          </span>
                        </Tooltip>
                      ) : (
                        <a href={`tel:${g.phone}`} className="hover:text-foreground hover:underline">
                          {formatPhone(g.phone)}
                        </a>
                      )}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <Smartphone className="size-3.5" />
                    {g.signedIn ? "Uses the app" : "Not signed in yet"}
                  </span>
                </div>
                {g.otherChildren.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-muted-foreground">Also parent of</span>
                    {g.otherChildren.map((c) => (
                      <Link
                        key={c.studentId}
                        href={`/students/${c.studentId}`}
                        className="rounded-full border bg-card px-2 py-0.5 font-medium transition hover:border-primary-ink/40 hover:text-primary-ink"
                      >
                        {c.name}
                        {c.classLabel ? ` · ${c.classLabel}` : ""}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
              {canManage && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`More for ${g.name}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    {!g.primary && (
                      <DropdownMenuItem onSelect={() => void patch(g, { primary: true }, `${g.name} is called first now`)}>
                        <Star /> Call first
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuLabel>Relation</DropdownMenuLabel>
                    {(Object.keys(RELATION_LABEL) as GuardianRelation[])
                      .filter((r) => r !== g.relation)
                      .map((r) => (
                        <DropdownMenuItem key={r} onSelect={() => void patch(g, { relation: r }, `${g.name} is now the ${RELATION_LABEL[r].toLowerCase()}`)}>
                          Make {RELATION_LABEL[r].toLowerCase()}
                        </DropdownMenuItem>
                      ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem tone="danger" disabled={s.guardians.length < 2} onSelect={() => setRemoving(g)}>
                      <Trash2 /> Remove
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </Card>
        ))}
      </div>

      {canManage &&
        (adding ? (
          <Card className="space-y-3 p-4">
            <GuardianRow g={adding} index={0} errors={errors} onChange={setAdding} onPrimary={() => setAdding({ ...adding, primary: !adding.primary })} />
            {error && <Note tone="danger">{error}</Note>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setAdding(null)}>
                Cancel
              </Button>
              <Button onClick={() => void add()} loading={busy}>
                Add contact
              </Button>
            </div>
          </Card>
        ) : (
          s.guardians.length < 4 && (
            <Button
              variant="outline"
              onClick={() => {
                setErrors({});
                setError(null);
                setAdding(
                  newGuardian(
                    s.guardians.some((g) => g.relation === "mother") ? (s.guardians.some((g) => g.relation === "father") ? "guardian" : "father") : "mother",
                  ),
                );
              }}
            >
              <Plus /> Add a parent or guardian
            </Button>
          )
        ))}

      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(v) => !v && setRemoving(null)}
        title={`Remove ${removing?.name ?? ""}?`}
        description={
          removing?.otherChildren.length
            ? `They stay a parent of ${removing.otherChildren.map((c) => c.name).join(", ")}, but no longer see ${s.name} in the app.`
            : `They no longer see ${s.name} in the app, and lose access to it with no other child here.`
        }
        confirmLabel="Remove"
        onConfirm={async () => {
          if (!removing) return;
          onChanged(await api.delete<StudentDetail>(`/students/${s.id}/guardians/${removing.id}`));
          toast.success(`${removing.name} removed`);
        }}
      />
    </div>
  );
}
