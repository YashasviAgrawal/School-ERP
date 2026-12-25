import { Suspense } from "react";
import { AttendanceTodayPage } from "@/components/attendance/today-page";

export const metadata = { title: "Attendance" };

export default function Attendance() {
  return (
    <Suspense>
      <AttendanceTodayPage />
    </Suspense>
  );
}
