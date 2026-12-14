import { FlaskConical } from "lucide-react";

/** Development helper listing seeded demo accounts. Hidden in production. */
export function DemoAccounts({ rows }: { rows: { label: string; value: string }[] }) {
  if (process.env.NODE_ENV === "production") return null;
  return (
    <details className="group mt-6 rounded-xl border border-dashed bg-card/60 px-4 py-3 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-muted-foreground">
        <FlaskConical className="size-4" /> Demo accounts (seed data)
      </summary>
      <dl className="mt-3 grid gap-1.5">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd className="font-mono text-xs">{r.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
