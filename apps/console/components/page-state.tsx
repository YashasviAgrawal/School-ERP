"use client";
import Link from "next/link";
import { CloudOff, Lock, SearchX, TriangleAlert } from "lucide-react";
import { ApiError } from "@erp/api-client";
import type { PlatformRoleKey } from "@erp/contracts";
import { Button, EmptyState, Skeleton } from "@erp/ui";
import { useSession } from "@/lib/session";

/** What to show when a page's data couldn't load, in words that say what to do. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  if (e?.status === 403) return <NoAccess />;
  if (e?.status === 404)
    return (
      <EmptyState
        icon={SearchX}
        title="Not found"
        description="It may have been removed, or the link is wrong."
        action={
          <Button asChild variant="outline">
            <Link href="/schools">Go to schools</Link>
          </Button>
        }
      />
    );
  return (
    <EmptyState
      icon={e?.isNetwork ? CloudOff : TriangleAlert}
      title={e?.isNetwork ? "Can't reach the server" : "That didn't load"}
      description={e?.message ?? "Something went wrong. Please try again."}
      action={
        onRetry && (
          <Button variant="outline" onClick={onRetry}>
            Try again
          </Button>
        )
      }
    />
  );
}

export function NoAccess() {
  return (
    <EmptyState
      icon={Lock}
      title="Your console role doesn't open this page"
      description="Ask a super admin if you need it for your work."
      action={
        <Button asChild variant="outline">
          <Link href="/">Go to the overview</Link>
        </Button>
      }
    />
  );
}

/** Shows the page only to these console roles (the API checks again on every call). */
export function RequireRole({ roles, children }: { roles: PlatformRoleKey[]; children: React.ReactNode }) {
  const { is, me } = useSession();
  if (!me) return null;
  return is(...roles) ? <>{children}</> : <NoAccess />;
}

export function ListSkeleton({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={className} aria-busy="true" aria-label="Loading">
      <div className="space-y-2.5">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className="h-14" />
        ))}
      </div>
    </div>
  );
}
