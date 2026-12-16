import { Suspense } from "react";
import { PapersPage } from "@/components/papers/papers-page";

export const metadata = { title: "Question papers" };

export default function Papers() {
  return (
    <Suspense>
      <PapersPage />
    </Suspense>
  );
}
