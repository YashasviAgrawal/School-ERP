import { Suspense } from "react";
import { ExamPage } from "@/components/exams/exam-page";

export const metadata = { title: "Exam" };

export default async function Exam({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <ExamPage id={id} />
    </Suspense>
  );
}
