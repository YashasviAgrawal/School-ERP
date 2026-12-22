import { Suspense } from "react";
import { ParentsPage } from "@/components/parents/parents-page";

export const metadata = { title: "Parents" };

export default function Parents() {
  return (
    <Suspense>
      <ParentsPage />
    </Suspense>
  );
}
