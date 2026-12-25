import { Suspense } from "react";
import { RegisterPage } from "@/components/attendance/register-page";

export const metadata = { title: "Register" };

export default async function SectionRegister({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  return (
    <Suspense>
      <RegisterPage sectionId={sectionId} />
    </Suspense>
  );
}
