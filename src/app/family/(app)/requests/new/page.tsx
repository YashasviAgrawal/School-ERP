import Link from "next/link";
import { ArrowLeft, Inbox } from "lucide-react";
import { eq } from "drizzle-orm";
import { getFamilyContext, withChild } from "@/server/context/family";
import { classTeacherName, listTypes } from "@/server/modules/requests/service";
import { students } from "@/server/core/people/schema";
import { getSchoolById } from "@/server/core/platform/schools";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { RaiseForm } from "@/components/requests/raise-form";
import { todayISO } from "@/lib/dates";

export const metadata = { title: "New request" };

export default async function NewFamilyRequest({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const sp = await searchParams;
  const { child } = await getFamilyContext();
  const back = (
    <Link href="/family/requests" className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <ArrowLeft className="size-4" /> Requests
    </Link>
  );
  if (!child.modules.includes("requests") || child.readOnly || !child.sessionId)
    return (
      <div>
        {back}
        <EmptyState icon={Inbox} title="Requests aren't open" description={child.readOnly ? `${child.firstName} has left the school.` : "Please contact the school office."} />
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
  const preset = data.types.find((t) => t.id === sp.type);
  return (
    <div>
      {back}
      <MobilePageTitle title={preset ? preset.name : "New request"} subtitle={`For ${child.name}`} />
      <RaiseForm
        studentId={child.id}
        childName={child.firstName}
        types={data.types.map((t) => ({ id: t.id, kind: t.kind, name: t.name, description: t.description, route: t.route }))}
        today={todayISO(school?.timeZone)}
        presetTypeId={preset?.id}
        profile={profile}
        classTeacher={data.teacher}
      />
    </div>
  );
}
