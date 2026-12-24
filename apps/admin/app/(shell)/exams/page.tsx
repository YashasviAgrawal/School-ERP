import { Suspense } from "react";
import { ExamsPage } from "@/components/exams/exams-page";

export const metadata = { title: "All exams" };

export default function Exams() {
  return (
    <Suspense>
      <ExamsPage />
    </Suspense>
  );
}
