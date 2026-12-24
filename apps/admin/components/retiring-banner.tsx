"use client";
import { RotateCw, TriangleAlert } from "lucide-react";
import { Button } from "@erp/ui";
import { formatDate } from "@/lib/format";
import { useRetiring } from "@/lib/retiring";

/** A strip under the top bar while this page talks to an API version being retired: reloading gets the new one. */
export function RetiringBanner() {
  const r = useRetiring();
  if (!r) return null;
  const until = r.sunset ? formatDate(r.sunset) : null;
  return (
    <div role="status" className="border-b border-warning/30 bg-warning-soft px-4 py-3 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <TriangleAlert className="hidden size-5 shrink-0 text-[color-mix(in_oklch,var(--warning)_70%,black)] sm:block dark:text-warning" aria-hidden />
        <p className="flex-1 text-sm text-foreground">
          <span className="font-semibold">A newer version of the admin panel is out.</span>{" "}
          {until ? `This page uses the old one, which stops working on ${until}.` : "This page uses the old one, which will stop working."} Reload the page to
          move to the new one. If this message stays after reloading, tell support.
        </p>
        <Button size="sm" variant="outline" className="self-start sm:self-auto" onClick={() => window.location.reload()}>
          <RotateCw /> Reload page
        </Button>
      </div>
    </div>
  );
}
