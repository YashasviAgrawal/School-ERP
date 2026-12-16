import { Suspense } from "react";
import { ImportsPage } from "@/components/imports/imports-page";

export const metadata = { title: "Import from Excel" };

export default function Imports() {
  return (
    <Suspense>
      <ImportsPage />
    </Suspense>
  );
}
