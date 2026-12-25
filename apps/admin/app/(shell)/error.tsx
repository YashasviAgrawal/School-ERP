"use client";
import { PageCrashed } from "@erp/ui/shell";

/** A page that broke while drawing: the menu stays, the page offers to try again. */
export default function ShellError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <PageCrashed error={error} reset={reset} where="page" />;
}
