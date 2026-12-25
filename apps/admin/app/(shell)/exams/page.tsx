import { Suspense } from "react";
import { ExamClassesPage } from "@/components/exams/classes-page";

export const metadata = { title: "Exams" };

export default function Exams() {
  return (
    <Suspense>
      <ExamClassesPage />
    </Suspense>
  );
}
