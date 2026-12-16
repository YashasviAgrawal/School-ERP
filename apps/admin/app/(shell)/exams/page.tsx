import { Suspense } from "react";
import { ExamsPage } from "@/components/exams/exams-page";

export const metadata = { title: "Exams & marks" };

export default function Exams() {
  return (
    <Suspense>
      <ExamsPage />
    </Suspense>
  );
}
