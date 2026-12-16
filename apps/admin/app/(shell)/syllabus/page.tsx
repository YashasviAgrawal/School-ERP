import { Suspense } from "react";
import { SyllabusBoardPage } from "@/components/syllabus/board-page";

export const metadata = { title: "Syllabus & pacing" };

export default function Syllabus() {
  return (
    <Suspense>
      <SyllabusBoardPage />
    </Suspense>
  );
}
