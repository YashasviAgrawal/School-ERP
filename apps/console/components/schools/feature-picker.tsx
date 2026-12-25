"use client";
import { MODULES, MODULE_KEYS, type ModuleKey } from "@erp/contracts";
import { Badge, Checkbox, Switch, cn } from "@erp/ui";
import { Note } from "../bits";

/**
 * A school's features: all of its plan's (the default), or chosen by hand.
 * Used when setting up a school and when changing a school's plan.
 */
export function FeaturePicker({
  planName,
  planModules,
  customize,
  modules,
  error,
  onCustomize,
  onToggle,
  onReset,
}: {
  planName: string;
  planModules: readonly string[];
  customize: boolean;
  modules: readonly string[];
  error?: string;
  onCustomize: (on: boolean) => void;
  onToggle: (m: ModuleKey, on: boolean) => void;
  onReset: () => void;
}) {
  const added = modules.filter((m) => !planModules.includes(m)).length;
  const removed = planModules.filter((m) => !modules.includes(m)).length;
  const sameAsPlan = added === 0 && removed === 0;
  return (
    <div className={cn("rounded-xl border p-5", customize && "border-primary/40")}>
      <label className="flex cursor-pointer items-start justify-between gap-4">
        <span>
          <span className="block text-sm font-medium">Choose features by hand</span>
          <span className="mt-0.5 block text-sm text-muted-foreground">
            {customize
              ? `Tick what this school gets. ${planName} still sets its limits.`
              : `Off: the school gets every feature in ${planName}, and follows the plan if it changes.`}
          </span>
        </span>
        <Switch checked={customize} onCheckedChange={(v) => onCustomize(v === true)} aria-label="Choose features by hand" />
      </label>

      {customize && (
        <div className="mt-4 space-y-3">
          {error && (
            <div data-problem>
              <Note tone="danger">{error}</Note>
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Features">
            {MODULE_KEYS.map((m) => (
              <label
                key={m}
                className={cn(
                  "flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition hover:bg-muted",
                  modules.includes(m) && "border-primary/30 bg-primary/5",
                )}
              >
                <Checkbox checked={modules.includes(m)} onCheckedChange={(v) => onToggle(m, v === true)} />
                <span className="min-w-0 flex-1">{MODULES[m]}</span>
                {!planModules.includes(m) && <Badge tone="info">Not in plan</Badge>}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {modules.length} of {MODULE_KEYS.length} features
              {sameAsPlan
                ? ` · the same as ${planName}`
                : ` · ${[added && `${added} added`, removed && `${removed} taken out`].filter(Boolean).join(", ")} compared with ${planName}`}
            </span>
            {!sameAsPlan && (
              <button type="button" onClick={onReset} className="font-medium text-primary hover:underline">
                Reset to {planName}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
