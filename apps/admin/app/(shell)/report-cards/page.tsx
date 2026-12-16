import { Suspense } from "react";
import { ReportCardsPage } from "@/components/exams/report-cards-page";

export const metadata = { title: "Report cards" };

export default function ReportCards() {
  return (
    <Suspense>
      <ReportCardsPage />
    </Suspense>
  );
}
