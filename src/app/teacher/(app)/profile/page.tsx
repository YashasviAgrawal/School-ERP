import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getTeacherContext } from "@/server/context/teacher";
import { Avatar } from "@/components/ui/misc";
import { MobilePageTitle } from "@/components/mobile/bits";
import { TeacherProfileForm } from "@/components/people/teacher-profile-form";
import { StaffPhoto } from "@/components/people/staff-controls";

export const metadata = { title: "My profile" };

export default async function TeacherProfile() {
  const ctx = await getTeacherContext();
  return (
    <div>
      <Link href="/teacher/more" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> More
      </Link>
      <MobilePageTitle title="My profile" subtitle={`${ctx.staff?.designation ?? "Teacher"} · ${ctx.staff?.employeeNo ?? ""}`} />
      <div className="mb-4 flex flex-col items-center gap-2">
        {ctx.staff ? (
          <>
            <StaffPhoto staffId={ctx.staff.id} name={ctx.user.name} src={ctx.user.photoUrl} canEdit self size={88} />
            <span className="text-xs text-muted-foreground">Tap the photo to change it</span>
          </>
        ) : (
          <Avatar name={ctx.user.name} src={ctx.user.photoUrl} size={88} className="ring-4" />
        )}
      </div>
      <TeacherProfileForm initial={{ name: ctx.user.name, email: ctx.user.email ?? "", qualifications: ctx.staff?.qualifications ?? "" }} mobile={ctx.user.mobile} />
    </div>
  );
}
