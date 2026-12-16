import { Suspense } from "react";
import { TeachersPage } from "@/components/timetable/teachers-page";

export const metadata = { title: "Teachers' timetables" };

export default function Teachers() {
  return (
    <Suspense>
      <TeachersPage />
    </Suspense>
  );
}
