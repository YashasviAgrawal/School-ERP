import { Suspense } from "react";
import { AttendanceReportPage } from "@/components/reports/attendance-report";

export const metadata = { title: "Attendance report" };

export default function AttendanceReport() {
  return (
    <Suspense>
      <AttendanceReportPage />
    </Suspense>
  );
}
