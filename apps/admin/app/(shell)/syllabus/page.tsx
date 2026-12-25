import { Suspense } from "react";
import { SyllabusBoardPage } from "@/components/syllabus/board-page";

export const metadata = { title: "Syllabus and pacing" };

export default function Syllabus() {
  return (
    <Suspense>
      <SyllabusBoardPage />
    </Suspense>
  );
}
