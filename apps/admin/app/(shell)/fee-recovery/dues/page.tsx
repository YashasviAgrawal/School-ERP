import { Suspense } from "react";
import { DuesPage } from "@/components/fees/dues-page";

export const metadata = { title: "Dues and defaulters" };

export default function FeeDues() {
  return (
    <Suspense>
      <DuesPage />
    </Suspense>
  );
}
