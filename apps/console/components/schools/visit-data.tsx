"use client";
import * as React from "react";
import { Eye, type LucideIcon } from "lucide-react";
import { Button, Card, EmptyState } from "@erp/ui";
import { api } from "@/lib/api";
import type { useVisitReason } from "../reason";

export type VisitReasonApi = ReturnType<typeof useVisitReason>;

/**
 * Data from inside a school (its admins, the support view): loaded with the
 * visit reason header once a reason is given. Each load is one logged visit.
 */
export function useVisitData<T>(path: string, visit: VisitReasonApi) {
  const [state, setState] = React.useState<{ data?: T; error?: unknown; key?: string }>({});
  const [tick, setTick] = React.useState(0);
  const key = visit.reason ? `${path}|${visit.reason}|${tick}` : null;

  React.useEffect(() => {
    if (!key || !visit.reason) return;
    let stale = false;
    void visit
      .withReason((headers) => api.get<T>(path, { headers }))
      .then(
        (data) => !stale && data !== null && setState({ data, key }),
        (error: unknown) => !stale && setState((s) => ({ ...s, error, key })),
      );
    return () => {
      stale = true;
    };
    // reason is part of the key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, path]);

  return { data: state.data, error: state.key === key ? state.error : undefined, reload: () => setTick((t) => t + 1), opened: Boolean(visit.reason) };
}

/** Before a reason is given: what is behind the door, and a button to open it. */
export function OpenWithReason({ icon: Icon, title, description, visit }: { icon: LucideIcon; title: string; description: string; visit: VisitReasonApi }) {
  return (
    <Card>
      <EmptyState
        icon={Icon}
        title={title}
        description={description}
        action={
          <Button onClick={() => void visit.ask()}>
            <Eye /> Open with a reason
          </Button>
        }
      />
    </Card>
  );
}
