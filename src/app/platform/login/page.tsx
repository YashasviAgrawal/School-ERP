import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { PlatformLoginForm } from "@/components/auth/forms";
import { DemoAccounts } from "@/components/auth/demo-accounts";

export const metadata: Metadata = { title: "Platform console" };

export default function PlatformLoginPage() {
  return (
    <AuthShell
      surface="Platform console"
      title="VPS team sign in"
      subtitle="Onboard schools, manage plans, modules and app clients."
      school={{ name: "VPS Platform", brandColor: "#1e1b4b", city: "Internal" }}
      highlights={[
        "Create a school in five guided steps",
        "Switch modules on per school and plan",
        "Support access only with a reason — always audited",
      ]}
    >
      <Suspense>
        <PlatformLoginForm />
      </Suspense>
      <DemoAccounts
        rows={[
          { label: "Super admin", value: "admin@vps.in" },
          { label: "Password", value: "Vps@12345" },
        ]}
      />
    </AuthShell>
  );
}
