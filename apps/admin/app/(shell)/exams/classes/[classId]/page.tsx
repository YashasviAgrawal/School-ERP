import { Suspense } from "react";
import { ClassExamPage } from "@/components/exams/class-page";

export const metadata = { title: "Class exams" };

export default async function ClassExams({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  return (
    <Suspense>
      <ClassExamPage classId={classId} />
    </Suspense>
  );
}
