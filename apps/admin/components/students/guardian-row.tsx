"use client";
import * as React from "react";
import { Link2, Star, Trash2, UserRoundCheck } from "lucide-react";
import { RELATION_LABEL, normalizePhone, type GuardianLookup, type GuardianRelation } from "@erp/contracts";
import { Button, Field, Input, Select, cn } from "@erp/ui";
import { api } from "@/lib/api";

export type GuardianDraft = { key: string; relation: GuardianRelation; phone: string; name: string; primary: boolean };

/**
 * One parent or guardian: relation, mobile number and name. When the number
 * is complete, the school is asked whether it already belongs to a parent
 * here; if so the name is filled in and the new child becomes a sibling on
 * the same sign-in.
 */
export function GuardianRow({
  g,
  index,
  errors,
  onChange,
  onRemove,
  onPrimary,
  onFound,
}: {
  g: GuardianDraft;
  index: number;
  errors: Record<string, string>;
  onChange: (g: GuardianDraft) => void;
  onRemove?: () => void;
  onPrimary: () => void;
  onFound?: (lookup: GuardianLookup) => void;
}) {
  // the answer is kept with the number it was for, so an edited number hides it at once
  const [answer, setAnswer] = React.useState<{ phone: string; lookup: GuardianLookup } | null>(null);
  const phone = normalizePhone(g.phone);
  const lookup = answer && answer.phone === phone ? answer.lookup : null;

  // fill in the name of a parent the school already knows, with the row as it is when the answer comes
  const answered = React.useEffectEvent((r: GuardianLookup) => {
    if (r.name && !g.name.trim()) onChange({ ...g, name: r.name });
    if (r.children.length) onFound?.(r);
  });

  React.useEffect(() => {
    if (!phone) return;
    let stale = false;
    const t = setTimeout(() => {
      api
        .get<GuardianLookup>("/students/guardian-lookup", { query: { phone } })
        .then((r) => {
          if (stale) return;
          setAnswer({ phone, lookup: r });
          answered(r);
        })
        .catch(() => undefined);
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [phone]);

  const err = (k: string) => errors[`guardians.${index}.${k}`];

  return (
    <div className={cn("rounded-xl border p-4 transition", g.primary && "border-primary-ink/30 bg-primary/[0.03]")}>
      <div className="mb-3 flex items-center gap-2">
        <span className="text-sm font-semibold">{index === 0 ? "First contact" : `Contact ${index + 1}`}</span>
        <button
          type="button"
          onClick={onPrimary}
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium transition",
            g.primary ? "bg-primary-soft text-primary-soft-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
          aria-pressed={g.primary}
        >
          <Star className={cn("size-3", g.primary && "fill-current")} />
          {g.primary ? "Called first" : "Call first"}
        </button>
        {onRemove && (
          <Button type="button" variant="ghost" size="icon-sm" className="ml-auto" onClick={onRemove} aria-label={`Remove contact ${index + 1}`}>
            <Trash2 />
          </Button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-[9rem_11rem_1fr]">
        <Field label="Relation">
          <Select value={g.relation} onChange={(e) => onChange({ ...g, relation: e.target.value as GuardianRelation })}>
            {Object.entries(RELATION_LABEL).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Mobile number" required error={err("phone")}>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">+91</span>
            <Input
              value={g.phone}
              onChange={(e) => onChange({ ...g, phone: e.target.value.replace(/[^\d\s+]/g, "").slice(0, 14) })}
              inputMode="tel"
              placeholder="98765 43210"
              className="pl-11"
              aria-invalid={Boolean(err("phone"))}
              aria-label={`Mobile number of contact ${index + 1}`}
            />
          </div>
        </Field>
        <Field label="Full name" required error={err("name")}>
          <Input
            value={g.name}
            onChange={(e) => onChange({ ...g, name: e.target.value })}
            placeholder={g.relation === "mother" ? "e.g. Sunita Sharma" : "e.g. Rakesh Sharma"}
            aria-invalid={Boolean(err("name"))}
            aria-label={`Name of contact ${index + 1}`}
          />
        </Field>
      </div>
      {lookup?.exists && (
        <div className="mt-3 flex items-start gap-2 rounded-lg bg-info-soft px-3 py-2 text-[13px] text-info">
          {lookup.children.length ? <Link2 className="mt-0.5 size-4 shrink-0" /> : <UserRoundCheck className="mt-0.5 size-4 shrink-0" />}
          <span>
            {lookup.children.length ? (
              <>
                Already a parent here
                {lookup.name ? <span className="font-medium"> ({lookup.name})</span> : null}, of{" "}
                {lookup.children.map((c) => `${c.name}${c.classLabel ? ` (${c.classLabel})` : ""}`).join(", ")}. This child is linked as a sibling: one sign-in
                for all of them.
              </>
            ) : (
              "This number already has an account. They'll see this child with the same sign-in."
            )}
          </span>
        </div>
      )}
    </div>
  );
}

let n = 0;
export const newGuardian = (relation: GuardianRelation, primary = false): GuardianDraft => ({ key: `g${++n}`, relation, phone: "", name: "", primary });
