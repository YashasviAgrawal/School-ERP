import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { TeacherLoginForm } from "@/components/auth/forms";
import { DemoAccounts } from "@/components/auth/demo-accounts";

export const metadata: Metadata = { title: "Teacher login" };

export default function TeacherLoginPage() {
  return (
    <AuthShell
      surface="VPS Teacher"
      title="Good to see you, teacher"
      subtitle="Sign in to mark attendance, post homework and enter marks for your classes."
      highlights={[
        "Attendance in under a minute — everyone present by default",
        "Your timetable across every section",
        "Works in more than one school with a single account",
      ]}
    >
      <Suspense>
        <TeacherLoginForm />
      </Suspense>
      <DemoAccounts
        rows={[
          { label: "Class teacher 7-B (OTP)", value: "9100000010" },
          { label: "Employee ID login", value: "STANTHONY · EMP010 · Demo@123" },
          { label: "Teaches in 2 schools", value: "9100000011" },
        ]}
      />
    </AuthShell>
  );
}
