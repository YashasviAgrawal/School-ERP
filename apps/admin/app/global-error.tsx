"use client";
import { PageCrashed } from "@erp/ui/shell";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";

/** The whole app broke (even the layout): a full-page card in place of everything. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full antialiased">
        <PageCrashed error={error} reset={reset} where="app" fullPage />
      </body>
    </html>
  );
}
