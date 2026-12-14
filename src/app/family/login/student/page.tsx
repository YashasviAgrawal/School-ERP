import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { StudentLoginForm } from "@/components/auth/forms";
import { DemoAccounts } from "@/components/auth/demo-accounts";
import { getBrandedFamilyClient, getSchoolByCode } from "@/server/core/platform/schools";
import { withTenant } from "@/server/db/tenant";
import { getSetting } from "@/server/core/settings";
import { familyAppMetadata } from "@/server/pwa/metadata";

/** In a school's own app (?school=CODE) the student sign-in belongs to that app too. */
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ school?: string }> }): Promise<Metadata> {
  const { school } = await searchParams;
  return { title: "Student sign-in", ...(school ? await familyAppMetadata(school) : {}) };
}

/**
 * The optional student login (doc "Login methods": "Student (optional, senior classes) ·
 * Admission number + password set by the parent · Sees only their own record, no switcher").
 */
export default async function StudentLoginPage({ searchParams }: { searchParams: Promise<{ school?: string }> }) {
  const { school: code } = await searchParams;
  const school = code ? await getSchoolByCode(code) : null;
  const branded = school && school.status !== "suspended" ? await getBrandedFamilyClient(school.code) : null;
  const brand = school && branded ? school : null;
  const allowed = brand ? await withTenant({ schoolId: brand.id }, (tx) => getSetting(tx, brand.id, "auth.studentLogin")) : true;
  const parentLogin = brand ? `/family/login?school=${brand.code}` : "/family/login";

  return (
    <AuthShell
      surface="Student sign-in"
      title={brand ? `Hi! Sign in to ${brand.shortName ?? brand.name}` : "Hi! Sign in as a student"}
      subtitle="Use your admission number and the password your parent set for you."
      school={brand ? { name: brand.name, logoUrl: brand.logoUrl, brandColor: brand.brandColor, city: brand.city } : null}
      highlights={["Today's homework and what's due tomorrow", "Your timetable for the week", "Your marks and report cards"]}
    >
      {allowed ? (
        <Suspense>
          <StudentLoginForm brandedCode={brand?.code ?? null} />
        </Suspense>
      ) : (
        <p data-testid="student-login-off" className="rounded-xl border bg-muted/60 px-4 py-3.5 text-sm text-muted-foreground">
          {brand!.shortName ?? brand!.name} hasn&apos;t turned on student login. Your parents can see everything in their app.
        </p>
      )}
      <p className="mt-6 text-center text-sm text-muted-foreground">
        A parent?{" "}
        <Link href={parentLogin} className="font-medium text-primary hover:underline">
          Sign in with your mobile number
        </Link>
      </p>
      <DemoAccounts
        rows={[
          { label: "School code", value: "STANTHONY" },
          { label: "Student (Aarav, Class 7)", value: "SA140901" },
          { label: "Password", value: "Aarav2026" },
        ]}
      />
    </AuthShell>
  );
}
