import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { FamilyLoginForm } from "@/components/auth/forms";
import { DemoAccounts } from "@/components/auth/demo-accounts";
import { getBrandedFamilyClient, getSchoolByCode } from "@/server/core/platform/schools";
import { familyAppMetadata } from "@/server/pwa/metadata";


/** A school's own login (?school=CODE) installs as that school's app. */
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ school?: string }> }): Promise<Metadata> {
  const { school } = await searchParams;
  return { title: "Parent login", ...(school ? await familyAppMetadata(school) : {}) };
}

export default async function FamilyLoginPage({ searchParams }: { searchParams: Promise<{ school?: string }> }) {
  const { school: code } = await searchParams;
  const school = code ? await getSchoolByCode(code) : null;
  const branded = school ? await getBrandedFamilyClient(school.code) : null;
  const brand = school && branded ? school : null;

  return (
    <AuthShell
      surface={brand ? "Parent & student app" : "VPS parent app"}
      title={brand ? `Welcome to ${brand.shortName ?? brand.name}` : "Hello! Let's find your children"}
      subtitle={
        brand
          ? "Sign in with your mobile number to see attendance, homework, notices and results."
          : "One login for every child at every VPS school, grouped by school."
      }
      school={brand ? { name: brand.name, logoUrl: brand.logoUrl, brandColor: brand.brandColor, city: brand.city } : null}
      highlights={[
        "Today's attendance, homework and notices at a glance",
        "Switch between brothers and sisters in one tap",
        "Apply for leave in three taps",
      ]}
    >
      <Suspense>
        <FamilyLoginForm schoolCode={brand?.code ?? null} />
      </Suspense>
      <DemoAccounts
        rows={[
          { label: "Parent (3 children, 2 schools)", value: "9200000001" },
          { label: "Parent (1 child)", value: "9200000002" },
          { label: "Branded app", value: "/family/login?school=STANTHONY" },
        ]}
      />
    </AuthShell>
  );
}
