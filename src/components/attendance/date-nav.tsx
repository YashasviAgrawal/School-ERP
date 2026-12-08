"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addDays, fmtDate } from "@/lib/dates";

/** Previous / next day, a date box, and "Today" — for the office's attendance pages. */
export function DateNav({ date, today, href }: { date: string; today: string; href: string }) {
  const router = useRouter();
  const go = (d: string) => `${href}${href.includes("?") ? "&" : "?"}date=${d}`;
  const next = addDays(date, 1);
  return (
    <div className="flex items-center gap-2">
      <Button asChild variant="outline" size="icon" aria-label="Previous day">
        <Link href={go(addDays(date, -1))}>
          <ChevronLeft />
        </Link>
      </Button>
      <Input
        type="date"
        value={date}
        max={today}
        aria-label="Date"
        className="w-40"
        onChange={(e) => e.target.value && router.push(go(e.target.value))}
      />
      {next <= today ? (
        <Button asChild variant="outline" size="icon" aria-label="Next day">
          <Link href={go(next)}>
            <ChevronRight />
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="icon" disabled aria-label="Next day">
          <ChevronRight />
        </Button>
      )}
      {date !== today && (
        <Button asChild variant="soft" size="md" title={fmtDate(today, "weekday")}>
          <Link href={go(today)}>Today</Link>
        </Button>
      )}
    </div>
  );
}
