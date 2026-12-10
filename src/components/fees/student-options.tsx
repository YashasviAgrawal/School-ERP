"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BadgePercent, Bus, Plus, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { inr } from "@/components/fees/bits";
import { setStudentHeadAction, studentConcessionAction } from "@/server/modules/fees/actions";

/**
 * What is particular to this student: heads the office added (transport, at their own amount
 * if the stop is farther) and concessions (sibling, staff ward, merit).
 */
export function StudentOptions({
  sessionId,
  studentId,
  firstName,
  canManage,
  canConcede,
  added,
  optional,
  given,
  concessions,
}: {
  sessionId: string;
  studentId: string;
  firstName: string;
  canManage: boolean;
  canConcede: boolean;
  added: { headId: string; name: string; amount: number | null; note: string | null }[];
  optional: { id: string; name: string }[];
  given: { id: string; name: string; label: string; note: string | null; by: string }[];
  concessions: { id: string; name: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [head, setHead] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [conc, setConc] = React.useState("");
  const [note, setNote] = React.useState("");
  const run = (fn: () => Promise<{ ok: boolean; error?: { message: string } }>, done: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error!.message);
      toast.success(done);
      after?.();
      router.refresh();
    });
  const canAdd = optional.filter((o) => !added.some((a) => a.headId === o.id));
  const canGive = concessions.filter((c) => !given.some((g) => g.id === c.id));

  return (
    <Card className="divide-y overflow-hidden" data-testid="student-options">
      <section className="p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <Bus className="size-4 text-muted-foreground" /> Added fees
        </h2>
        <p className="mb-3 text-xs text-muted-foreground">Heads only some students pay, such as transport.</p>
        {added.length ? (
          <ul className="space-y-2">
            {added.map((a) => (
              <li key={a.headId} className="flex items-center gap-2 rounded-xl bg-muted/60 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{a.name}</span>
                  <span className="block text-xs text-muted-foreground">{a.amount != null ? `${inr(a.amount)} per instalment` : "At the class's amount"}</span>
                </span>
                {canManage && (
                  <Button variant="ghost" size="icon" aria-label={`Take ${a.name} off`} disabled={pending} onClick={() => run(() => setStudentHeadAction(sessionId, studentId, a.headId, { on: false }), `${a.name} taken off`)}>
                    <X />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">None for {firstName}.</p>
        )}
        {canManage && canAdd.length > 0 && (
          <div className="mt-3 flex gap-2">
            <Select value={head} onChange={(e) => setHead(e.target.value)} aria-label="Head to add" className="h-9">
              <option value="">Add a fee…</option>
              {canAdd.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </Select>
            {head && <Input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="Own ₹ (optional)" className="h-9 w-36" aria-label="Amount per instalment" />}
            {head && (
              <Button size="sm" className="h-9" loading={pending} onClick={() => run(() => setStudentHeadAction(sessionId, studentId, head, { on: true, amount: amount ? Number(amount) : null }), "Added", () => (setHead(""), setAmount("")))}>
                <Plus /> Add
              </Button>
            )}
          </div>
        )}
      </section>
      <section className="p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <BadgePercent className="size-4 text-muted-foreground" /> Concessions
        </h2>
        <p className="mb-3 text-xs text-muted-foreground">Taken off this session&apos;s fees. Every change is in the audit log.</p>
        {given.length ? (
          <ul className="space-y-2">
            {given.map((g) => (
              <li key={g.id} className="flex items-center gap-2 rounded-xl bg-success-soft/50 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{g.name}</span> <span className="text-success">{g.label}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {g.note ? `${g.note} · ` : ""}by {g.by}
                  </span>
                </span>
                {canConcede && (
                  <Button variant="ghost" size="icon" aria-label={`Remove ${g.name}`} disabled={pending} onClick={() => run(() => studentConcessionAction(sessionId, studentId, g.id, false), `${g.name} concession removed`)}>
                    <X />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No concession.</p>
        )}
        {canConcede && canGive.length > 0 && (
          <div className="mt-3 space-y-2">
            <Select value={conc} onChange={(e) => setConc(e.target.value)} aria-label="Concession to give" className="h-9">
              <option value="">Give a concession…</option>
              {canGive.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.label})
                </option>
              ))}
            </Select>
            {conc && (
              <div className="flex gap-2">
                <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Why (e.g. sister in Class 9)" className="h-9" />
                <Button size="sm" className="h-9" loading={pending} onClick={() => run(() => studentConcessionAction(sessionId, studentId, conc, true, note || null), "Concession given", () => (setConc(""), setNote("")))}>
                  Give
                </Button>
              </div>
            )}
          </div>
        )}
      </section>
    </Card>
  );
}
