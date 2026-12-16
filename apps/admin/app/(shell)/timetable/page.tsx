import { Suspense } from "react";
import { TimetablePage } from "@/components/timetable/sections-page";

export const metadata = { title: "Timetable" };

export default function Timetable() {
  return (
    <Suspense>
      <TimetablePage />
    </Suspense>
  );
}
