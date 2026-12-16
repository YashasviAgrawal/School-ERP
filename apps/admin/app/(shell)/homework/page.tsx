import { Suspense } from "react";
import { DailyLogPage } from "@/components/homework/log-page";

export const metadata = { title: "Daily log" };

export default function DailyLog() {
  return (
    <Suspense>
      <DailyLogPage />
    </Suspense>
  );
}
