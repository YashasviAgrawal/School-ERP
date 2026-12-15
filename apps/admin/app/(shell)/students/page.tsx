import { Suspense } from "react";
import { StudentsPage } from "@/components/students/students-page";

export const metadata = { title: "Students" };

export default function Students() {
  return (
    <Suspense>
      <StudentsPage />
    </Suspense>
  );
}
