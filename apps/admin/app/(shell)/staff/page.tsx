import { Suspense } from "react";
import { StaffPage } from "@/components/staff/staff-page";

export const metadata = { title: "Staff" };

export default function Staff() {
  return (
    <Suspense>
      <StaffPage />
    </Suspense>
  );
}
