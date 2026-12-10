import Link from "next/link";
import { ArrowLeft, Inbox } from "lucide-react";
import { eq } from "drizzle-orm";
import { getParentContext, withChild } from "@/server/context/family";
import { classTeacherName, listTypes } from "@/server/modules/requests/service";
import { students } from "@/server/core/people/schema";
import { getSchoolById } from "@/server/core/platform/schools";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { RaiseForm } from "@/components/requests/raise-form";
import { todayISO } from "@/lib/dates";
import { typeText } from "@/lib/i18n";

export const metadata = { title: "New request" };

export default async function NewFamilyRequest({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const sp = await searchParams;
  const { child, t } = await getParentContext();
  const back = (
    <Link href="/family/requests" className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <ArrowLeft className="size-4" /> {t.requests.title}
    </Link>
  );
  if (!child.modules.includes("requests") || child.readOnly || !child.sessionId)
    return (
      <div>
        {back}
        <EmptyState icon={Inbox} title={t.requests.notOpen} description={child.readOnly ? t.requests.left(child.firstName) : t.requests.contactOffice} />
      </div>
    );
  const school = await getSchoolById(child.schoolId);
  const data = await withChild(child.id, async (tx) => {
    const [types, [s], teacher] = await Promise.all([listTypes(tx, child.schoolId, { activeOnly: true }), tx.select().from(students).where(eq(students.id, child.id)), classTeacherName(tx, child.schoolId, child.sectionId)]);
    return { types, s, teacher };
  });
  const profile: Record<string, string | null> = {
    firstName: data.s.firstName,
    lastName: data.s.lastName,
    dateOfBirth: data.s.dateOfBirth,
    gender: data.s.gender ? data.s.gender[0].toUpperCase() + data.s.gender.slice(1) : null,
    bloodGroup: data.s.bloodGroup,
    addressLine: data.s.addressLine,
    city: data.s.city,
    state: data.s.state,
    pincode: data.s.pincode,
  };
  const preset = data.types.find((x) => x.id === sp.type);
  return (
    <div>
      {back}
      <MobilePageTitle title={preset ? typeText(t, preset.name) : t.requests.newRequest} subtitle={t.common.forName(child.name)} />
      <RaiseForm
        studentId={child.id}
        childName={child.firstName}
        types={data.types.map((x) => ({ id: x.id, kind: x.kind, name: typeText(t, x.name), description: x.description ? typeText(t, x.description) : null, route: x.route }))}
        today={todayISO(school?.timeZone)}
        presetTypeId={preset?.id}
        profile={profile}
        classTeacher={data.teacher}
      />
    </div>
  );
}
