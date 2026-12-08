import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { AuthShell } from "@/components/auth/auth-shell";
import { AdminLoginForm } from "@/components/auth/forms";
import { DemoAccounts } from "@/components/auth/demo-accounts";
import { getSchoolByCode, getSchoolBySubdomain } from "@/server/core/platform/schools";

export const metadata: Metadata = { title: "School admin login" };

/** The school comes from the sub-domain (stanthony.<domain>) or a school code on this page. */
export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ school?: string }> }) {
  const { school: code } = await searchParams;
  const host = (await headers()).get("host") ?? "";
  const sub = host.split(":")[0].split(".");
  const fromSubdomain = sub.length > 1 && !["www", "localhost"].includes(sub[0]) ? await getSchoolBySubdomain(sub[0]) : null;
  const school = fromSubdomain ?? (code ? await getSchoolByCode(code) : null);

  return (
    <AuthShell
      surface="School admin panel"
      title={school ? `Sign in to ${school.shortName ?? school.name}` : "Sign in to your school"}
      subtitle="For principals, school admins and office staff."
      school={school ? { name: school.name, logoUrl: school.logoUrl, brandColor: school.brandColor, city: school.city } : null}
      highlights={[
        "A setup checklist that takes you from zero to go-live",
        "Today's attendance, pending requests and notices on one dashboard",
        "Roles & permissions you control — down to each action",
      ]}
    >
      <Suspense>
        <AdminLoginForm defaultSchoolCode={school?.code} lockSchool={!!fromSubdomain} />
      </Suspense>
      <DemoAccounts
        rows={[
          { label: "School code", value: "STANTHONY" },
          { label: "Principal", value: "principal@stanthony.edu.in" },
          { label: "School admin", value: "admin@stanthony.edu.in" },
          { label: "Office staff", value: "office@stanthony.edu.in" },
          { label: "Password (all)", value: "Demo@123" },
        ]}
      />
    </AuthShell>
  );
}
